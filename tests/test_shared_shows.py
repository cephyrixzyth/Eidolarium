"""Sharing saved shows between people, and editing one show together."""
import io
import json
import pathlib
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import shared_shows  # noqa: E402
from account_error import AccountError  # noqa: E402

A, B, C = "client-aaaa", "client-bbbb", "client-cccc"


def show(**more):
    return json.dumps({"format": "eidolarium", "version": 1, "name": "Night one", "cues": [{"scene": "a", "seconds": 5}], **more})


class Base(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.store = accounts.AccountStore(pathlib.Path(self.folder.name) / "accounts.db")
        self.ana, self.ben, self.cleo = (self.store.create_user(n, "long enough") for n in ("ana", "ben", "cleo"))
        self.shares, self.live = self.store.shares, self.store.shares.live
        self.store.save_show(self.ana, "Night one", show())
        self.id = self.store.shows(self.ana)[0]["id"]

    def tearDown(self):
        self.store.close()
        self.folder.cleanup()

    def refused(self, status, run, *args, **more):
        with self.assertRaises(AccountError) as caught:
            run(*args, **more)
        self.assertEqual(caught.exception.status, status, str(caught.exception))
        return str(caught.exception)


class SharingTests(Base):
    def test_a_show_is_private_until_shared(self):
        self.refused(404, self.shares.text, self.ben, self.id)
        self.shares.share(self.ana, self.id, "ben", "view")
        self.assertIn("Night one", self.shares.text(self.ben, self.id))
        self.refused(404, self.shares.text, self.cleo, self.id)
        listed = self.shares.shared_with(self.ben)
        self.assertEqual([(s["name"], s["owner"], s["edit"]) for s in listed], [("Night one", "ana", False)])
        self.assertEqual(self.shares.decorate(self.store.shows(self.ana))[0]["shared"], [{"person": "ben", "edit": False}])

    def test_only_editors_save_and_never_over_newer_work(self):
        self.shares.share(self.ana, self.id, "ben", "view")
        base = self.shares.shared_with(self.ben)[0]["updated"]
        self.refused(403, self.shares.save, self.ben, self.id, show(fade=1), base)
        self.shares.share(self.ana, self.id, "ben", "edit")
        saved = self.shares.save(self.ben, self.id, show(fade=1), base)
        self.assertEqual(json.loads(self.store.show(self.ana, "Night one"))["fade"], 1)
        self.store.now = lambda: saved["updated"] + 10
        self.store.save_show(self.ana, "Night one", show(fade=2), overwrite=True)
        self.refused(409, self.shares.save, self.ben, self.id, show(fade=3), saved["updated"])
        self.assertEqual(json.loads(self.store.show(self.ana, "Night one"))["fade"], 2)

    def test_everybody_and_taking_it_back(self):
        self.shares.share(self.ana, self.id, None, "edit")
        self.assertTrue(self.shares.access(self.cleo, self.id, edit=True)["edit"])
        self.refused(409, self.shares.leave, self.cleo, self.id)
        self.refused(403, self.shares.share, self.cleo, self.id, "ben", "edit")
        self.shares.share(self.ana, self.id, None, "off")
        self.refused(404, self.shares.access, self.cleo, self.id)
        self.shares.share(self.ana, self.id, "ben", "view")
        self.shares.leave(self.ben, self.id)
        self.assertEqual(self.shares.shared_with(self.ben), [])
        self.refused(404, self.shares.share, self.ana, self.id, "nobody", "view")
        self.refused(400, self.shares.share, self.ana, self.id, "ana", "view")

    def test_removing_a_person_or_show_ends_the_share(self):
        self.shares.share(self.ana, self.id, "ben", "view")
        self.store.delete_user("ana")
        self.assertEqual(self.shares.shared_with(self.ben), [])
        self.assertEqual(self.store._q("SELECT COUNT(*) FROM shares")[0][0], 0)

    def clip(self, user, data):
        digest = accounts.clip_digest(io.BytesIO(data).read, len(data))
        self.store.add_clip(user, digest, io.BytesIO(data).read, len(data))
        return digest

    def test_clips_come_along_with_a_shared_show(self):
        digest, other = self.clip(self.ana, b"film one"), self.clip(self.ana, b"private film")
        self.store.save_show(self.ana, "Night one", show(clip=digest), overwrite=True)
        self.assertFalse(self.store.readable_clip(self.ben, digest).exists())
        self.shares.share(self.ana, self.id, "ben", "edit")
        self.assertEqual(self.store.readable_clip(self.ben, digest).read_bytes(), b"film one")
        self.assertFalse(self.store.readable_clip(self.ben, other).exists())
        self.assertFalse(self.store.has_clip(self.ben, digest))  # so the studio still makes Ben's own copy
        # A clip an editor adds to the show reaches the owner, and is not swept while the show uses it.
        added = self.clip(self.ben, b"film two")
        # The owner naming it is not enough: then anybody could ask for a clip by sharing a show with its owner.
        self.shares.share(self.ana, self.id, "ben", "edit")
        self.store.save_show(self.ana, "Night one", show(more=added), overwrite=True)
        self.assertFalse(self.store.readable_clip(self.ana, added).exists())
        self.store.save_show(self.ana, "Night one", show(clip=digest), overwrite=True)
        self.shares.save(self.ben, self.id, show(clip=digest, more=added), self.shares.shared_with(self.ben)[0]["updated"])
        self.assertEqual(self.store.readable_clip(self.ana, added).read_bytes(), b"film two")
        self.assertEqual(self.store.prune_clips(self.ben)["removed"], 0)

    def test_the_library_of_a_server(self):
        library = self.store.library
        digest = self.clip(self.ana, b"loop")
        item = {"format": "eidolarium-library-item", "version": 1, "kind": "look", "title": " Red  room ", "tags": ["warm", 5],
                "thumb": "https://spy.example/a.png", "doc": {"model": {"hash": digest}}}
        new = library.add(self.ana, item)["id"]
        [listed] = library.items(self.ben)
        self.assertEqual((listed["title"], listed["by"], listed["tags"], listed["own"], "thumb" in listed), ("Red room", "ana", ["warm"], bool(self.ben["admin"]), False))
        self.assertEqual(json.loads(library.text(new))["doc"], item["doc"])
        # Stars, a line of text and how many took it, from everybody here.
        key = "s%d" % new
        library.rate(self.ana, key, 5, " Glows \n nicely ")
        library.rate(self.ben, key, 1)
        library.rate(self.ben, key, 2)
        library.took(self.ben, key)
        library.took(self.ben, key)
        library.rate(self.ben, "cpaper-lanterns", 4)
        rates = library.rates(self.ben)
        self.assertEqual(rates[key], {"sum": 7, "votes": 2, "taken": 1, "mine": 2, "note": "", "notes": [{"by": "ana", "stars": 5, "text": "Glows nicely"}]})
        self.assertEqual(rates["cpaper-lanterns"]["mine"], 4)
        library.rate(self.ben, key, 0)
        self.assertEqual(library.rates(self.ana)[key]["votes"], 1)
        for where, stars in ((key, 6), (key, True), ("s999", 3), ("x1", 3), ("c../a", 3), (None, 3)):
            with self.assertRaises(AccountError):
                library.rate(self.ben, where, stars)
        # Its video comes along, and stays while the library has the item.
        self.assertEqual(self.store.readable_clip(self.ben, digest).read_bytes(), b"loop")
        self.assertEqual(self.store.prune_clips(self.ana)["removed"], 0)
        with self.assertRaises(AccountError):
            library.remove(self.ben, new)
        for bad in ({}, {**item, "kind": "exe"}, {**item, "title": " "}, {**item, "doc": "x"}, None):
            with self.assertRaises(AccountError):
                library.add(self.ana, bad)
        # An item that names a clip its owner does not have gives nothing away.
        private = self.clip(self.ben, b"private")
        library.add(self.ana, {**item, "doc": {"hash": private}})
        self.assertFalse(self.store.readable_clip(self.ana, private).exists())
        library.remove(self.ana, new)
        self.assertNotIn(key, library.rates(self.ana))
        self.assertFalse(self.store.readable_clip(self.ben, digest).exists())


class ChangeTests(unittest.TestCase):
    def test_operations(self):
        doc = {"show": {"cues": [1, 2, 3], "text": "a😀b", "o": {"k": 1}}, "code": {}}
        run = shared_shows.apply_op
        self.assertEqual(run(doc, ["show", "cues"], {"at": 1, "del": 1, "add": [8, 9]})["show"]["cues"], [1, 8, 9, 3])
        self.assertEqual(run(doc, ["show", "text"], {"at": 3, "del": 0, "ins": "!"})["show"]["text"], "a😀!b")
        self.assertEqual(run(doc, ["show", "o", "k"], {"x": 1})["show"]["o"], {})
        self.assertEqual(run(doc, ["show", "cues", 2], {"v": {"a": 1}})["show"]["cues"], [1, 2, {"a": 1}])
        self.assertEqual(doc["show"]["cues"], [1, 2, 3])
        # Half of a surrogate pair may arrive on its own; the other half completes it.
        half = run(doc, ["show", "text"], {"at": 1, "del": 1, "ins": "\ud83d"})
        self.assertEqual(half["show"]["text"], "a😀b")
        for path, op in ((["show", "cues", 7], {"v": 1}), (["show", "cues"], {"at": 9, "del": 0, "add": []}),
                         (["show", "no", "k"], {"v": 1}), (["show", "text"], {"at": 0, "del": 99, "ins": ""}),
                         (["show", "o"], {"at": 0, "del": 0, "add": []}), (["show", "nope"], {"x": 1})):
            with self.assertRaises(AccountError):
                run(doc, path, op)

    def test_the_frame_of_a_show_cannot_be_changed(self):
        for op in ({"p": ["show"], "v": 1}, {"p": ["show", "format"], "v": "x"}, {"p": ["other", "k"], "v": 1}, {"p": ["show", "a"]}, 5):
            with self.assertRaises(AccountError):
                shared_shows.check_ops([op])


class LiveTests(Base):
    def setUp(self):
        super().setUp()
        self.shares.share(self.ana, self.id, "ben", "edit")
        self.shares.share(self.ana, self.id, "cleo", "view")
        self.room = self.live.join(self.ana, self.id, A)

    def change(self, user, client, version, *ops, room=None):
        return self.live.change(user, self.id, client, room or self.room["room"], version, list(ops), 100)

    def wait(self, user, client, version=0, people=0, said=0, seconds=0):
        return self.live.wait(user, self.id, client, self.room["room"], version, people, said, seconds)

    def test_a_change_reaches_the_other_and_is_saved(self):
        joined = self.live.join(self.ben, self.id, B)
        self.assertEqual({m["name"] for m in joined["members"]}, {"ana", "ben"})
        self.assertEqual(len({m["color"] for m in joined["members"]}), 2)
        got = []
        waiting = threading.Thread(target=lambda: got.append(self.wait(self.ben, B, 0, joined["people"], 0, 10)))
        waiting.start()
        self.change(self.ana, A, 0, {"p": ["show", "cues", 0, "seconds"], "v": 9})
        waiting.join(5)
        self.assertEqual(got[0]["changes"][0]["ops"][0]["v"], 9)
        # Reading the show takes in what has not been written down yet.
        self.assertEqual(json.loads(self.store.show(self.ana, "Night one"))["cues"][0]["seconds"], 9)

    def test_a_change_against_an_old_version_is_refused(self):
        self.live.join(self.ben, self.id, B)
        self.change(self.ana, A, 0, {"p": ["show", "fade"], "v": 1})
        self.refused(409, self.change, self.ben, B, 0, {"p": ["show", "fade"], "v": 2})
        self.assertEqual(self.change(self.ben, B, 1, {"p": ["show", "fade"], "v": 2})["version"], 2)

    def test_a_change_that_fails_halfway_leaves_nothing(self):
        self.refused(422, self.change, self.ana, A, 0, {"p": ["show", "fade"], "v": 3}, {"p": ["show", "cues", 5], "v": 1})
        self.assertEqual(self.wait(self.ana, A)["version"], 0)

    def test_watchers_cannot_change_and_taking_back_ends_it(self):
        self.live.join(self.cleo, self.id, C)
        self.refused(403, self.change, self.cleo, C, 0, {"p": ["show", "fade"], "v": 1})
        self.shares.share(self.ana, self.id, "cleo", "off")
        self.refused(404, self.wait, self.cleo, C)

    def test_a_held_part_is_for_one_person(self):
        self.live.join(self.ben, self.id, B)
        self.live.hold(self.ben, self.id, B, "cues", True)
        self.assertIn("ben", self.refused(423, self.change, self.ana, A, 0, {"p": ["show", "cues"], "v": []}))
        self.change(self.ana, A, 0, {"p": ["show", "projection"], "v": {}})
        self.refused(409, self.live.hold, self.ana, self.id, A, "cues", True)
        self.live.hold(self.ana, self.id, A, "cues", False)  # the owner frees it
        self.change(self.ana, A, 1, {"p": ["show", "cues"], "v": []})
        self.live.hold(self.ben, self.id, B, "mapping", True)
        self.live.leave(self.ben, self.id, B)
        self.change(self.ana, A, 2, {"p": ["show", "plan"], "v": {}})

    def test_someone_elses_place_in_the_room_cannot_be_used(self):
        self.live.join(self.ben, self.id, B)
        self.refused(410, self.change, self.ben, A, 0, {"p": ["show", "fade"], "v": 1})
        self.refused(410, self.change, self.ana, A, 0, {"p": ["show", "fade"], "v": 1}, room="an older room")

    def test_a_clip_brought_in_live_reaches_the_owner(self):
        data = b"film three"
        digest = accounts.clip_digest(io.BytesIO(data).read, len(data))
        self.store.add_clip(self.ben, digest, io.BytesIO(data).read, len(data))
        self.live.join(self.ben, self.id, B)
        self.change(self.ben, B, 0, {"p": ["show", "clip"], "v": digest})
        self.assertEqual(self.store.readable_clip(self.ana, digest).read_bytes(), data)

    def test_an_empty_room_is_not_used_again(self):
        self.change(self.ana, A, 0, {"p": ["show", "fade"], "v": 1})
        self.live.leave(self.ana, self.id, A)
        base = self.shares.shared_with(self.ben)[0]["updated"]
        self.shares.save(self.ben, self.id, show(fade=99), base)
        self.assertEqual(self.live.join(self.ana, self.id, A)["doc"]["show"]["fade"], 99)

    def test_a_deleted_show_stays_deleted(self):
        self.store.delete_show(self.ana, "Night one")
        self.refused(404, self.shares.write, {"id": self.id}, show())
        self.assertEqual(self.store.shows(self.ana), [])

    def test_two_saves_at_once_do_not_both_pass(self):
        self.live.leave(self.ana, self.id, A)
        base, passed = self.shares.shared_with(self.ben)[0]["updated"], []
        body = show(filler="x" * 2_000_000)

        def save():
            try:
                passed.append(self.shares.save(self.ben, self.id, body, base))
            except AccountError:
                pass
        both = [threading.Thread(target=save) for _ in range(2)]
        for one in both:
            one.start()
        for one in both:
            one.join()
        self.assertEqual(len(passed), 1)

    def test_numbers_that_no_browser_can_read_are_refused(self):
        for bad in (float("inf"), float("nan")):
            self.refused(422, self.change, self.ana, A, 0, {"p": ["show", "tempo"], "v": bad})

    def test_words_between_studios_are_not_kept(self):
        joined = self.live.join(self.ben, self.id, B)
        self.live.say(self.ana, self.id, A, {"midi": [144, 60, 100]})
        self.assertEqual(self.wait(self.ben, B, 0, joined["people"], 0)["says"][0]["data"], {"midi": [144, 60, 100]})
        self.assertNotIn("says", self.wait(self.ana, A, 0, 99, 0))
        self.assertNotIn("midi", self.store.show(self.ana, "Night one"))

    def test_far_behind_gets_the_whole_show(self):
        self.live.join(self.ben, self.id, B)
        for i in range(shared_shows.LOG_CHANGES + 2):
            self.change(self.ana, A, i, {"p": ["show", "fade"], "v": i})
        self.assertIn("doc", self.wait(self.ben, B, 0))
        self.assertEqual(len(self.wait(self.ben, B, 400)["changes"]), 2)

    def test_code_is_shared_but_not_saved_in_the_show(self):
        self.change(self.ana, A, 0, {"p": ["code", "user-1"], "v": "void main(){}"})
        self.live.flush_all()
        self.assertNotIn("void main", self.store.show(self.ana, "Night one"))
        self.refused(413, self.change, self.ana, A, 1, {"p": ["code", "user-1"], "v": 5})

    def test_an_ordinary_save_over_a_live_show_is_refused(self):
        self.assertIn("ana", self.refused(409, self.store.save_show, self.ana, "Night one", show(), overwrite=True))
        self.refused(409, self.shares.save, self.ben, self.id, show(), 0)
        self.store.delete_show(self.ana, "Night one")
        self.refused(404, self.wait, self.ana, A)

    def test_the_room_saves_itself_and_empties(self):
        self.change(self.ana, A, 0, {"p": ["show", "fade"], "v": 3})
        self.live.leave(self.ana, self.id, A)
        self.assertEqual(json.loads(self.store._q("SELECT body FROM shows")[0][0])["fade"], 3)
        until = time.time() + 5
        while self.live.rooms and time.time() < until:
            time.sleep(0.05)
        self.assertEqual(self.live.rooms, {})

    def test_silent_studios_are_dropped(self):
        clock = [time.monotonic()]
        self.live.now = lambda: clock[0]
        self.live.join(self.ben, self.id, B)
        clock[0] += shared_shows.MEMBER_SECONDS - 1
        self.wait(self.ana, A)
        clock[0] += 5
        self.assertEqual(self.live.names(self.id), ["ana"])


if __name__ == "__main__":
    unittest.main()

# Working together

Several people can share shows, edit one show at the same time, and pass looks on to others.

Sharing and editing together need a server with [sign-in](docker-unraid.md#sign-in-and-saved-shows) on, because the show lives there. The Shared library works without one.

## Share a show

Save the show in **My shows**, then press **Share** beside it. Choose a person or **Everybody here**, and whether they can look at it or edit it. **Stop sharing** takes it back at any time.

They find it under **My shows > Shared with me**. **Open a copy** makes a copy they can change without touching yours. With leave to edit, they can also save back to your show. If you changed it in the meantime, the studio says so instead of writing over your work.

Video clips and sounds in the show come along. The studio fetches them from the owner's account.

**Copy a link to it** gives an address that takes the people it is shared with straight in once they have signed in.

## Edit a show together

Press **Edit together** beside a saved show. Anyone who may edit it then sees who is in it and can press **Join**. Up to 32 people can be in one show.

- Every change reaches the others within a moment: cues, scenes, mapping, overlays, plan, settings of the show.
- Two people can work on the same thing. Changes to different parts are combined, down to different lines of one shader. If two people change the same value at once, the last one counts.
- Everyone shows up as a coloured label at the top. A coloured outline marks the control each person is on, and a pointer shows where they are on the projection map. Click a label for the list, and **Go there** to open the page that person is on.
- **Undo** takes back what you did, not what others did.
- The server saves the show as you go. **Stop editing together** leaves you with a copy; the others carry on.
- If the connection drops, keep working. Your changes are combined with the others' when it is back.

These stay your own: the picture on your screen, the live sliders, play and blackout, network video settings, and which cue is running. Running the cue list on one computer does not start it on the others. To run several computers as one show, use [linked studios](installs.md#several-studios-as-one). To edit what another computer is showing, without sign-in, see [Edit the show from another computer](installs.md#edit-the-show-from-another-computer).

A script that somebody else adds never starts by itself on your computer.

### Keep a part to yourself

Click your label and tick a part under **Keep a part to yourself**: cues, mapping, scenes or the rest. Others can still see it but not change it until you untick it or leave. The owner of the show can free a part that somebody forgot.

### Write a shader together

In the shader editor, set **Write together** to **Share this text**. The others pick your name in the same menu. Everybody types in the same text at the same time, and each person sees the result on their own screen.

### Share a MIDI controller

In the same list, tick **Let the others’ MIDI controllers play here** to have their knobs and pads work on your computer too. It is off until you turn it on.

## Shared library

**Shared library** in the side bar holds looks and shows to take into this studio. Each one says where it comes from:

| Label | What it is |
| --- | --- |
| Yours | Kept in this browser, for all your shows. |
| This server | Put there by somebody who can sign in here. |
| Community | From the [community library](https://github.com/cephyrixzyth/Eidolarium/tree/main/library). |
| Comes with Eidolarium | From the same library, and already on this computer. |

Click a look to add it to the show and put it on screen. Click a show to open it: your projector set-up stays, and the show that was open is kept under **Recent shows** in the Start window. Search, or narrow the list by kind, source or tag.

**Try** lets a look move in its own card, with the sound that plays. Your show and the picture on screen stay as they are.

**Stars.** Give an item one to five stars, and a line about what you think of it. Press the same star again to take them back. On a server with sign-in, everybody there sees the average, the lines and how many people took it, for its own items and those of the community. Without sign-in the stars are a note to yourself, kept in this browser. They are never sent to the community library. *Best rated* and *Most used* order the list by them.

The studio does not contact the community library until you press **Look for new community items**. The list and every item you opened are kept, so they work without the internet afterwards.

### Add one of yours

**Add yours…** takes the look on screen or the whole show. Give it a title and tags, say what others may do with it, and choose where it goes. Tick **Made with AI** if it was.

A shared show leaves out what belongs to your room: the projector set-up, network addresses, messages to other equipment, scripts, schedule and notes.

- **My library** keeps it in this browser.
- **This server** offers it to everybody who can sign in, with its videos. You or an administrator can remove it.
- **The community library** saves a file and opens the page where you hand it in. That needs a GitHub account and is public. It takes work under CC0, CC BY or MIT, without video files.

### Send a link

**Link** under an item copies an address that holds the look or show itself. Nothing is uploaded. Whoever opens it in their Eidolarium is asked before anything is added. Larger items do not fit in a link; use **Save file** and **Open an item file…** instead.

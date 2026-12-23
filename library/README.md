# Community library

Looks and shows that everybody may use, shown in the **Shared library** window of Eidolarium. They come with every version, and **Look for new community items** there fetches what was added since.

## Handing something in

1. In Eidolarium, open **Shared library**, press **Add yours…** and choose **The community library** under **Where**. Fill in the title, your name and what others may do with it. This saves a `.json` file.
2. [Upload the file](https://github.com/cephyrixzyth/Eidolarium/upload/main/library/items) to `library/items`. GitHub makes your own copy of the repository and offers to open a pull request; say in it that the work is yours to share.
3. Once it is accepted, it is in the library for everybody.

## What fits

- It is your own work, or you say whose it is and that its licence allows this. Give the names of shaders and presets you built on.
- The licence is CC0, CC BY or MIT, so that it can be used in any show, paid ones too.
- It needs no video or sound files, and is smaller than 2 MB.
- Work made with AI is welcome when **Made with AI** is ticked.
- No strobing faster than three flashes a second without `strobe` among the tags.

An item never changes once it is in. A new version is a new item.

## Taking something in

Try the item from its file, check the licence and the credit, merge it, then run `node tools/build-library.mjs` and commit `library.json`.

If something of yours is here and should not be, see [CREDITS.md](../CREDITS.md#something-of-yours-is-here-and-should-not-be).

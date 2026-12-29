# Privacy

Eidolarium runs on your own computer. It has no account with us, no adverts and no usage statistics. We receive nothing about you or your shows.

## What stays on your computer

Shows, clips, settings and the keys you enter are kept in the browser profile the studio runs in, and in the `.eidolarium` folder in your user folder. Sound, camera and screen input is used for the picture while the studio runs. It is kept only when you record or save it yourself. To remove everything, delete that folder and clear the site data of the studio's address in your browser.

If you turn on sign-in, names, passwords (stored only as salted hashes), saved shows and the show each person is working on are kept on the computer that runs the launcher, and its owner can manage them.

## What goes over the internet

| When | To | What |
| --- | --- | --- |
| About once a day in the portable, Git and Docker copies, unless turned off under **Settings › Updates** | GitHub | A request for the newest version number. GitHub sees your internet address, as with any visit. The Microsoft Store copy does not do this. |
| You search for pictures and clips online | Openverse, Wikimedia Commons | Your search words |
| You read the media player on Linux or a Mac while Spotify plays | Spotify's picture server | The address of the cover, as Spotify itself asks for it |
| You press Find lyrics, or have every new track looked up | LRCLIB | The title and artist of the track |
| You add live weather or air quality | Open-Meteo | The place you chose |
| You use AI pictures, AI video or the assistant | The service whose address or key you entered | Your prompt, and the pictures or show details it needs |
| You put a web page in the picture | That page | What a browser sends to any page |
| You use captions, the teleprompter or live data with speech, unless **Recognise on this computer** is on | Google for Chrome, Microsoft for Edge | The sound of the microphone |
| You have captions translated by the language model | The service whose address you entered | The text of the captions |
| You turn on Stream chat | Twitch, or YouTube with your own key | The channel or stream you entered. Nothing is written in the chat. |
| You set up alerts, a stream, MQTT, a linked studio or a show machine | The address you entered | The message, picture, show or values you chose to send |

Those services have their own privacy terms. None of them is used until you turn it on or start it.

## On your local network

Phone remotes, projector computers, lights, OSC and NDI use your local network when you turn them on. The phone remote asks for a PIN.

The guest page, when you turn it on, is open to everyone on that network without a PIN. The photos, messages, names and song wishes guests send are kept in the `guests` folder on your computer until you delete them. What people send with `!say` and `!song` in the chat of your stream is kept there as well. Votes are counted with a random number that each phone makes for itself. The numbers and network addresses are kept in memory only, to stop repeated votes.

## Links to a plan

If you make a link to a plan for a client, the plan is stored on your own server and anyone with the link can see it until the link ends or you switch it off. The server counts how often it was opened and when last, and keeps no address of who looked.

## Questions

Open an [issue](https://github.com/cephyrixzyth/Eidolarium/issues/new). It is public, so leave out anything private.

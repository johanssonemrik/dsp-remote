# DSP Remote for iPhone

Controls a For-X XQ-48DSP V3 car audio processor over Bluetooth. It is a new app written from scratch that speaks the same Bluetooth protocol as the Android app. It is unofficial and not made or approved by For-X.

## Get the IPA without a Mac

1. Make a new repository on GitHub. Private is fine.
2. Upload everything in this folder, including the hidden `.github` folder.
3. Open **Actions**, choose **Build IPA without a Mac**, and wait for the green tick. It takes a minute or two.
4. Open the finished run, download **DSPRemote-ipa** and unzip it. Inside is `DSPRemote.ipa`.

You can also run `linux-build/build.sh` on any Linux computer. **Build IPA** does the same on a real Mac with Xcode, but GitHub's Macs often have long queues.

## Put it on the iPhone

1. Install [Sideloadly](https://sideloadly.io) on a Windows PC or Mac and connect the iPhone by cable.
2. Drop `DSPRemote.ipa` into Sideloadly, enter your Apple ID and press Start.
3. On the iPhone, turn on Developer Mode under Settings, Privacy & Security.
4. Trust your Apple ID under Settings, General, VPN & Device Management.

With a free Apple ID the app stops opening after 7 days. Run Sideloadly again to renew it.

With a Mac: `brew install xcodegen && xcodegen generate`, open `DSPRemote.xcodeproj`, choose your team and press Run.

## First time with the real DSP

1. Turn the amplifiers off, or the volume right down.
2. Close the PC software and the Android app. The DSP talks to one at a time.
3. Connect and let it read. It writes no settings until you change something.
4. Compare a few values with the Android app before you change anything.
5. Try one small change, for example mute on CH1, and check that the right channel reacts.

## What is different from the Android app

- No password screen.
- No browsing of folders on the USB stick. Play, pause, next, previous, repeat and track names are there.
- No player for music stored on the phone. Pair the DSP in the iPhone's Bluetooth settings and play from any app.
- Tapping a slider does nothing; you have to drag it, so the volume can not jump.
- Tweeter channels ask before the high-pass is turned off, and the slider stops at 1 kHz.
- The Q number is the same as in the Android app, so you can copy settings across.

## Files

| Path | What it is |
| --- | --- |
| `www/core.js` | The Bluetooth protocol and all tuning values |
| `www/app.js`, `www/style.css` | The screens |
| `www/ble.js` | Links to the iPhone app, Web Bluetooth and the demo |
| `www/sim.js` | A simulated DSP for the demo and tests |
| `ios/Sources` | The iPhone app around it, with the Bluetooth radio |
| `linux-build` | The same iPhone app written so it builds without a Mac, plus a fake iOS to test it |
| `project.yml` | Recipe for the Xcode project |
| `.github/workflows` | Builds the IPA, and an optional web version for the Bluefy browser |

Run the tests with `node --test tests/*.test.js`. The typeface is Barlow, under the SIL Open Font License (`www/fonts/LICENSE-Barlow.txt`).

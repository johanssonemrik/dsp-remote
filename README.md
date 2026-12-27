# DSP Remote for iPhone

Control your **For-X XQ-48DSP V3** car audio processor from an iPhone. The official app is only for Android, so this one fills the gap.

### [Download DSPRemote.ipa](https://github.com/johanssonemrik/dsp-remote/releases/latest/download/DSPRemote.ipa)

<p>
  <img src="docs/home.png" width="250" alt="Home screen with volume, subwoofer level, source, USB player and presets">
  <img src="docs/channels.png" width="250" alt="Channel list with level, delay and polarity for one channel">
  <img src="docs/eq.png" width="250" alt="EQ curve for one channel with gain, frequency and Q">
</p>

Volume and sub level, source, 6 presets, level, delay and polarity for each channel, 31-band EQ, crossovers, mixer and USB playback.

## What you need

- An iPhone with iOS 15.4 or newer
- A Windows PC or a Mac, and a cable for the iPhone
- An Apple ID. A free one is enough.
- A For-X XQ-48DSP **V3** with its Bluetooth module plugged in. Other models will not connect.

The app is not in the App Store, so you install it from a computer with a free program called Sideloadly. It takes about 15 minutes the first time.

## Install it

**1. Get the computer ready**

- **Windows:** install iTunes and iCloud from Apple's website, not from the Microsoft Store. If you have the Microsoft Store version of iTunes, uninstall it first. Then restart the PC.
- **Mac:** nothing extra is needed.

Then install [Sideloadly](https://sideloadly.io).

**2. Connect the iPhone** with the cable. Tap **Trust** on the iPhone if it asks.

**3. Install the app**

1. [Download DSPRemote.ipa](https://github.com/johanssonemrik/dsp-remote/releases/latest/download/DSPRemote.ipa).
2. Open Sideloadly and drag the file into it.
3. Enter your Apple ID and press **Start**. Sideloadly asks for your password to sign the app. You can use a separate Apple ID if you don't want to enter your main one.
4. Wait until it says **Done**.

**4. Allow the app on the iPhone**

1. Open **Settings > General > VPN & Device Management**, tap your Apple ID and trust it.
2. On iOS 16 or newer, open **Settings > Privacy & Security > Developer Mode** and turn it on. The iPhone restarts. Unlock it and confirm. This setting only shows up after step 3.

**5. Open DSP Remote** and allow Bluetooth. You can tap **Try the demo** to look around without a DSP.

## Connect it the first time

> [!WARNING]
> Turn the amplifiers off or the volume to zero first. A wrong crossover can destroy a tweeter.

1. Close the PC software and the Android app. They can not be connected at the same time.
2. Turn on the DSP, open the app and choose your DSP in the list.
3. Wait while it reads your settings. Nothing is changed on the DSP while it reads.
4. Compare a few values with the Android app or the PC software before you change anything.

To play music from the iPhone, also pair the DSP under **Settings > Bluetooth**. Then play from any app.

**Keep your changes:** when the top of the screen says "Unsaved changes", open **System** and press **Save** next to a preset.

## Renew it every 7 days

With a free Apple ID, Apple lets the app run for 7 days. After that it won't open until you renew it.

Do step 3 again with the same file and the same Apple ID. Don't delete the app first. Your tuning is stored in the DSP, so you can't lose it this way.

Sideloadly can also renew it automatically while the computer is on and the iPhone is connected by cable or Wi-Fi sync. With a paid Apple developer account the app lasts a year.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| Sideloadly doesn't find the iPhone | Unlock it and tap **Trust**. Try another cable or USB port. On Windows, reinstall iTunes and iCloud from Apple's website and restart. |
| "Untrusted Developer" | Do step 4, part 1. |
| Developer Mode is missing in Settings | Finish step 3 first, then restart the iPhone and look again. |
| "Maximum App ID limit" or too many apps | A free Apple ID allows 3 apps installed this way. Remove one, or wait a few days. |
| "Failed to obtain anisette" | A temporary fault in Sideloadly. Try again later. |
| The app worked but no longer opens | The 7 days are over. Renew it as described above. |
| The DSP isn't in the list | Check that it is on and that its Bluetooth module is plugged in. Close the Android app. |
| "The PC software is connected to the DSP" | Close the PC software or unplug the USB cable. |
| "That device is not an XQ-48DSP V3" | The app only works with the V3, so it stops before changing anything. |

Still stuck? [Open an issue](https://github.com/johanssonemrik/dsp-remote/issues) and write your iPhone model, iOS version and what the screen says.

## Good to know

- This is an unofficial hobby app. It is not made or approved by For-X, and you use it at your own risk.
- It is new and has only been tried on very few phones.
- There is no password screen, no folder browsing on the USB stick and no player for music files stored on the phone.
- You have to drag a slider to move it. A tap does nothing, so the volume can't jump.
- Channels set as tweeters are protected: the high-pass slider stops at 1 kHz, and the app asks before you turn the high-pass off.
- The Q numbers are the same as in the Android app, so you can copy settings across.

<details>
<summary>For developers</summary>

The app was written from scratch and speaks the same Bluetooth protocol as the Android app.

| Path | What it is |
| --- | --- |
| `www/core.js` | The Bluetooth protocol and all tuning values |
| `www/app.js`, `www/style.css` | The screens |
| `www/ble.js` | Links to the iPhone app, Web Bluetooth and the demo |
| `www/sim.js` | A simulated DSP for the demo and tests |
| `linux-build` | The iPhone app around it, built without a Mac, plus a fake iOS to test it |
| `ios/Sources`, `project.yml` | The same thing in Swift, for Xcode |

- Tests: `node --test tests/*.test.js`
- Build on Linux: `linux-build/build.sh` (needs clang, lld, zip and python3 with Pillow)
- Build on a Mac: `brew install xcodegen && xcodegen generate`, then open `DSPRemote.xcodeproj`

Every push to `main` builds an IPA under **Actions**. The typeface is Barlow, under the SIL Open Font License (`www/fonts/LICENSE-Barlow.txt`).

</details>

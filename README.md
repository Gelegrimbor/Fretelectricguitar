# Fretwise

A personal electric guitar teacher for Android. Give it a recording and it works out the chords and riffs, then teaches the song step by step. Analysis runs on the phone. Songs are never uploaded.

**[Download for Android](https://github.com/Gelegrimbor/Fretelectricguitar/releases/latest/download/Fretwise.apk)**

## What it does

- **Adds a song** from an audio file, by listening through the microphone, or from an official 30-second preview found by name.
- **Works out** beat, key, chords and sections. Any chord can be corrected by hand.
- **Teaches** in order: tune, shapes, changes, picking, each part, riffs, whole song.
- **Listens** to you play a chord and says whether it is right.
- **Plays along** with the recording at 50% to 100% speed, same pitch, looping any part.
- **Writes riff tabs** with a choice of tunings (standard, Eb, drop D, D, drop C, C).

## How it listens

1. **Beats and bars**: Beat This! (small).
2. **Chords**: BTC transformer, combined with the note analysis in `src/dsp.ts`.
3. **Riffs**: HTDemucs 6-stem pulls guitar, bass and other instruments apart for one part of the song, then Basic Pitch writes down the notes and `src/tab.ts` places them on the neck.

4. **Deep listen** (optional): separates the whole song, uses the bass line and quiet notes to correct the chords, and shows inversions such as G/B.

On Android steps 1, 2 and the separation run natively (`ListenPlugin.java`, `Separator.java`). In a browser there is no separation, so riffs use the whole band.

## Known limits

- Chords on real guitar recordings (GuitarSet, two players, 20 tracks): see `npm run bench:real`. Results differ a lot by player and style. Jazz voicings are hardest. Settings were tuned with these tracks in view, so expect somewhat lower on new songs.
- Separation needs about 1.5 GB of free memory and a 64-bit phone. If memory is short, the app says so and uses the whole band.
- Riff tabs contain wrong notes and awkward positions. They are a starting point, not a score.
- Search by name gives a 30-second preview, not the full song.

## Build

```
npm ci
npm test
npm run dev     # in a browser
npm run bench   # accuracy on synthetic songs
npm run bench:deep   # normal against deep listening, on made-up songs with moving bass lines
npm run apk     # needs the Android SDK; output in android/app/build/outputs/apk/debug
```

Every push to `main` tests, builds and publishes the APK at the download link above. Raise the version in `package.json` and `android/app/build.gradle` for a new release.

## Open source used

| Project | Used for | Licence |
|---|---|---|
| [spotify/basic-pitch-ts](https://github.com/spotify/basic-pitch-ts) | Note transcription for riffs | Apache-2.0 |
| [tombatossals/chords-db](https://github.com/tombatossals/chords-db) | Chord fingerings (checked and filtered) | MIT |
| [BTC-ISMIR19](https://github.com/jayg996/BTC-ISMIR19) | Chord model | MIT |
| [Beat This!](https://github.com/CPJKU/beat_this) | Beat and bar model ([ONNX copy](https://huggingface.co/jenila-ai/beat-this-small0-onnx)) | MIT |
| [Demucs](https://github.com/facebookresearch/demucs) | Instrument separation ([ONNX copy](https://huggingface.co/StemSplitio/htdemucs-6s-onnx)) | MIT |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Runs the models | MIT |
| [Capacitor](https://github.com/ionic-team/capacitor) | Android app shell | MIT |
| [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) | Typeface | OFL-1.1 |

`models/split.onnx` was made from the separator with the scripts in `scripts/models`, run in number order. [GuitarSet](https://guitarset.weebly.com) (CC BY 4.0) was used for testing and is not included.

The note analysis in `src/dsp.ts` is original code based on published methods: NNLS chroma (Mauch and Dixon), beat tracking by dynamic programming (Ellis), Viterbi smoothing.

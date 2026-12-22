# Fretwise

A personal electric guitar teacher for Android. Give it a recording and it works out the chords and riffs, then teaches the song step by step. Analysis runs on the phone. Songs are never uploaded.

## What it does

- **Adds a song** from an audio file, by listening through the microphone, or from an official 30-second preview found by name.
- **Works out** beat, key, chords and sections. Any chord can be corrected by hand.
- **Teaches** in order: tune, shapes, changes, picking, each part, riffs, whole song.
- **Listens** to you play a chord and says whether it is right.
- **Plays along** with the recording at 50% to 100% speed, same pitch, looping any part.
- **Writes riff tabs** with a choice of tunings (standard, Eb, drop D, D, drop C, C).

## Known limits

- `npm run bench` scores the detector on 36 random synthetic songs: root right about 99% of the time, major/minor/power about 94%, exact type about 77% (7th chords about 50%). Real recordings are harder. Dense prog tracks tend to collapse into one long chord.
- Bars assume 4/4.
- Riff tabs hear the whole band, so dense mixes add wrong notes.
- Search by name gives a 30-second preview, not the full song.

## Build

```
npm ci
npm test
npm run dev     # in a browser
npm run apk     # needs the Android SDK; output in android/app/build/outputs/apk/debug
```

Every push to `main` also builds an APK: Actions tab, latest run, `fretwise-apk`.

## Open source used

| Project | Used for | Licence |
|---|---|---|
| [spotify/basic-pitch-ts](https://github.com/spotify/basic-pitch-ts) | Note transcription for riffs | Apache-2.0 |
| [tombatossals/chords-db](https://github.com/tombatossals/chords-db) | Chord fingerings (checked and filtered) | MIT |
| [Capacitor](https://github.com/ionic-team/capacitor) | Android app shell | MIT |
| [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) | Typeface | OFL-1.1 |

The chord detector in `src/dsp.ts` is original code based on published methods: NNLS chroma (Mauch and Dixon), beat tracking by dynamic programming (Ellis), Viterbi smoothing.

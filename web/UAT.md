# KosmoStream UAT checklist

Run this before merging any change to the app, and after each deploy to https://kosmogrow.com/KosmoStream/.

## Automated (about 15 seconds, free)

From the `web/` folder, one time per machine:

```
npm ci && npm run test:uat:install
```

Then, every time:

```
npm run test:uat
```

This builds the app into `web/uat-dist/` (ignored by git), serves it locally and runs `tests/uat.spec.ts` in Chromium at a **390×844** phone viewport and a **400px-wide** viewport. Weather, ZIP lookup and space-weather data are mocked, so no API key is needed and results don't depend on the weather. Bootstrap CSS still loads from its CDN, so the machine needs internet.

What it checks (each on both viewports):

| # | Check | How |
|---|---|---|
| 1 | Browser translation is off | `<html translate="no">`, `<meta name="google" content="notranslate">`, date labels carry `class="notranslate"` |
| 2 | All 7 carousel slides render | 7 slides in order: Today, Next 3 days, Week ahead, Moon almanac, Month ahead, Cellar, KosmoGrow; 7 slide dots |
| 3 | All 8 outlook cards render | Today card + Space weather + 3 (Next 3 days) + 3 (Week ahead), each with an action line |
| 4 | Date labels show real month abbreviations, never "John" | Every Biodynamic Outlook range reads Today / Tomorrow / "Dec 19" style; the page text never contains "John" |
| 5 | Today and Tomorrow labels are correct | First cards read Today, Tomorrow, then the weekday and date two days ahead |
| 6 | ZIP 19344 updates the location | Typing 19344 + Go shows Honey Brook, and it survives a reload |
| 7 | Updated timestamp is fresh | The "Updated" line is less than 2 minutes old |
| 8 | No horizontal overflow at ~400px | Page, legend and Settings fit the width, in all 4 languages |
| 9 | Each language renders | en, it, fr, es: `<html lang>` matches, day names and month abbreviations are native (Dec / dic / déc. / dic), weather text is requested in that language |
| 10 | Language switch persists | Settings → Language → Italiano, then reload: still Italian, `translate="no"` still set |

## Manual (2 minutes, on a real phone)

Open https://kosmogrow.com/KosmoStream/ on an Android phone in **Brave** and in **Chrome**:

- [ ] No "Translate this page?" prompt appears, and dates read Dec / Jan (never "John").
- [ ] Swipe through all 7 slides; nothing is cut off or scrolls sideways.
- [ ] Enter ZIP 19344 and tap Go: the location line shows Honey Brook.
- [ ] Today's card says Today, the next says Tomorrow.
- [ ] The "Updated" time at the bottom is a few minutes old at most.
- [ ] Settings → Language: switch to Italiano, Français, Español; dates and labels change, then reload and check the choice stuck. Switch back to English.
- [ ] With the phone set to Italian (or another listed language) and no saved choice, the app opens in that language.

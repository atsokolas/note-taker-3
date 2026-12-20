# Painted skies • December 19, 2026

All eight Painted scenes have new compositions. Each began with an original golden-hour painting generated with OpenAI ImageGen. That painting supplied the reference for each change of light and weather. The violet road curve draws on [Omarchy Quattro](https://github.com/basecamp/omarchy/blob/v4.0.0/themes/tokyo-night/backgrounds/0-winding-road.jpg). The saved Dreamer weather tile inspired the Golden Gate composition. Neither reference image is distributed in the apps.

| Saved landscape | What to look for |
| --- | --- |
| city | A commuter train rounds a bend opposite the illuminated Tokyo Tower. |
| dusklake | Red canoe at the pier, mirrored pines and northern lights after dark. |
| desert | Sandstone arch framing distant mesas, with a juniper on the far rim. |
| prairie | Windpump and tallgrass, opposite a cloud bank and swallows. |
| rural | A winding track connects an olive grove to a farmhouse with a lit window. |
| road | A violet pass above a chain of islands. |
| lake | A sail beneath the peak and a boathouse on the right. |
| coast | Golden Gate Bridge and a ferry crossing the bay. |

## Integration and test plan

- Preserve the existing landscape and style IDs. The other four styles and the museum paintings retain their previous artwork. Both apps share 40 Painted WebPs at 1881 × 836 including rain and snow. Avlio adds a hand-traced RGB mask per scene. Its segmentation script skips Painted because the compositions differ from the other styles.
- In Noeis choose Painted and walk the skies with Tokyo Midnight. Check the Library margins, wall preview and Cancel at 1440, 1320 and 430 CSS pixels. Try day, golden hour and night. Check that the windpump stays inside the preview. Switch styles, choose a museum painting and clear the wall to verify that the previous crop does not carry over.
- In Avlio’s Local Sky weather studio, compare midday, golden hour, night, rain and snow. Check the tower and canoe against phone labels. Watch water around the canoe, wet tracks in Rural and sky motion around the towers. Select a different style to check the original framing.

## Local results

Noeis built with source maps disabled. The wall, theme and preference suites passed 37 tests. Avlio built with a chunk-size warning and passed 37 Local Sky tests. Local Chromium used an empty mocked Library and illustrative Avlio weather data. The five new scenes loaded across three viewport widths. The Noeis wall walk was captured on desktop. Avlio’s living layer reported ready for each weather variant. Tokyo and Sunset lake also rendered with motion enabled during rain. The comparison gallery decoded all 128 views across the eight scenes.

The first three scenes retained their approved compositions. The five additional scenes replaced 2.55 MB with 3.63 MB in Noeis and 4.03 MB with 5.94 MB in Avlio, excluding masks and before copying all 80 weather variants to Noeis. Live accounts, physical devices and production remain unverified.

## Local weather

In Noeis, open Skies, turn on Local weather, allow location and choose Hang it. Only the on/off choice survives locally. Open-Meteo receives coordinates rounded to one decimal place. Check that Cancel restores the saved choice, a revoked grant does not prompt on reload and no request runs for a museum painting. Simulate a timeout and let the last observation age beyond 30 minutes. The wall should follow the device clock. Avlio uses its existing saved place or an already permitted device location.

Check thirty minutes before dawn through one hour after sunrise and one hour before sunset through thirty minutes after it. Rain and snow use dedicated plates graded for the light. Clouds, fog and storms change the color treatment. Check polar day and night with no solar events. Verify that the same landscape stays selected through changes of light and weather.

Local Chromium with a simulated location and forecast showed Tokyo at midday, dusk, night, in storms and in nighttime snow in both apps. The Noeis preview also showed rain at 1440, 1320 and 430 pixels, switched back on Cancel and retained the opt-in across reloads. Avlio used the Room component with a fixture account. These checks used mocked weather responses.

## Depth rollout · December 20

The approved Tokyo motion now applies to the eight landscapes in all five styles. Both projects use the same PaintedWeather and precipitation sources. The 40 small masks are copies of Avlio's existing masks. Only the selected mask is loaded, while its precipitation layer is visible. One canvas draws distant weather through the mask's red channel and nearer weather in front. Consecutive equal spans are merged, so separate openings under the desert arch and around the windmill stay intact. The crop follows the same background position as the wall.

Local weather remains device opt-in. Wind speed comes from the same rounded-coordinate forecast request. A stale reading, a disabled preference, a museum painting or a plain wall removes the canvas. Less motion and system reduced motion keep the still. Missing mask support leaves the weather plate visible.

### Release checks

- In Chromium use a synthetic permitted location and current rain or snow. Walk every Painted scene at 1440, 1320 and 430 CSS pixels. Confirm one precipitation layer at most, with the scene's own crop and no particles over the reading sheet. Toggle reduced motion while the scene is visible. Switch to Paintings and verify the layer leaves.
- In Avlio render the Room with a fixture saved place and the same weather. Verify the WebGL painting and one precipitation canvas, including after resizing. Compare against Noeis. Verify a second opening in a column survives clipping and a storm cannot exceed 510 rain streaks.
- Repeat on a physical phone for Safari and energy measurements before making device performance claims. Local tests use simulated forecasts.

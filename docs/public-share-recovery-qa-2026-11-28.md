# Public share recovery and registration QA

The unavailable Book, Museum, and Edition routes use one recovery component. Each retains its own status message and links to `/examples`, which visitors can open without an account. Registration keeps Show and Hide next to the password field with visible keyboard focus.

## Browser checks

Use the optimized frontend build with isolated public API responses. Check desktop Chromium at 1440 px, sidebar WebKit at 1320 px, and phone Chromium and WebKit at 430 px and 320 px across the light and dark themes.

- Open each missing share directly. Wait for its status and use Tab, then Enter, to follow **Browse public examples** without an account. Check that the link is visible, its hit area is at least 44 px high, and its text contrast is at least 4.5:1. Repeat a closed Museum using a direct piece address.
- Open a valid share for each type and check that it shows the Book, Museum piece, or Edition. A Book or Museum response with a null payload should show its unavailable state.
- Fill a test password. Tab from the field to **Show password** and press Space. Check that focus stays on the control, the input becomes readable, and **Hide password** restores masking without changing the value. Check that the control is at least 44 × 44 px, its contrast is at least 4.5:1, and the page fits at 320 px.

The optimized build and 62 scoped UI tests passed on Node 22.23.4. All three recovery links and password visibility passed in the five browser configurations above. The recovery links measured 44 px high and at least 12.10:1 contrast. The password control measured 56 × 44 px, with 12.10:1 in light mode and 15.37:1 in dark mode.

## Production recheck of other controls

Measured the deployed frontend at `d4f2d66a` in Chromium at 430 px and WebKit at 430 and 320 px. Protected pages used the original audit fixtures. The figures are rounded for readability.

| Control | Target | Light contrast | Dark contrast |
| --- | --- | --- | --- |
| Home thread answers | 41–65 × 17 px | 12.10:1 | 15.37:1 |
| Library shelf disclosure | 110–111 × 45 px | 12.10:1 | 15.37:1 |
| Book Keep this | 163–273 × 17 px | 4.17:1 | 5.48:1 |
| Wiki Edit, History, Share | 44–48 × 44 px | 5.62:1 | 9.84:1 |

In that build, Home and Book had short hit areas. Book also fell below 4.5:1 in the measured light theme. The Library and Wiki controls met the audit’s 44 px target in both themes. These measurements cover the sampled controls and viewports.

## Home and Book follow-up

Use the optimized frontend build and isolated reading fixtures. At 1440, 1320, 430, and 320 px, verify that **Open thread** and the three Home thread answers stay within the viewport and offer targets at least 44 × 44 px. Tab from **Open thread** to **Keep it**, check visible focus, and activate it with Space. Verify that all three choices reach the same thread with their own answers. In the Book margin, use Space to keep a passage and touch or click to release it. Check focus, the pressed state, and contrast for both **Keep this** and **Kept** in the light and dark themes.

All five browser configurations passed against the isolated fixtures. The Home and Book controls measured at least 44 × 44 px. **Keep this** and **Kept** measured 12.10:1 in light and 15.37:1 in dark. The optimized build and 50 scoped UI tests passed on Node 22.23.4. The test log included React `act` and jsdom console diagnostics.

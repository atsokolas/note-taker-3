# Connections request recovery QA

The app consent and agent approval screens share the same recovery controls. A person with an unusable request can return to the app or agent that started it, or use **Open Connections** to reach the Agents tab directly.

## Cases

| Request state | Expected result |
| --- | --- |
| Missing request identifier | Show how to start a fresh request. Do not look up or submit a request. |
| Unavailable request or expired link | Show the reason and the way back. Remove approval, denial, and stale retry actions. |
| Failed lookup | Offer **Try loading again**. Retrying only loads the request. |
| Expiry during a decision | Remove the submitted controls and show how to start a fresh request. |
| Already approved agent request | Show the existing approval receipt. |
| Unconfirmed decision | Tell the person to check the initiating app or agent. Send no second decision. |
| Pending request | Keep the existing app scope choices and denial, or the agent code requirement and approval. |

Check the app consent URL, its existing ChatGPT alias, and the agent approval URL. Use an isolated account and controlled API responses for browser checks. Verify keyboard activation of **Open Connections**, the selected Agents tab, a 44 × 44 px minimum target, text contrast, and no page-level horizontal overflow on desktop and phone. Include Chromium at 1440 and 430 px and WebKit at 1320, 430 and 320 px.

The affected server route suites use an isolated MongoDB. Keep real OAuth grants, production credentials and user records out of the browser fixtures.

## Local result

The optimized UI rendered all five browser configurations. The recovery link measured 44 px high and at least 127 px wide, with 12.10:1 light and 15.37:1 dark text contrast. The expired routes fit with no page-level horizontal overflow at 320 px. The browser checks activated the recovery link with the keyboard and verified the Agents tab, lookup retry, and decision outcomes.

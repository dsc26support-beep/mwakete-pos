# Troubleshooting

| Problem | What to do |
|---|---|
| "Verify your email" and nothing syncs | Open Business setup -> Cloud account, press the link in the verification email, then Sync now. |
| A till says a new version but behaves like the old one | Before v79 an update could store old files. Open the till online, wait for "A new version of the app is ready", Reload now. v79 or later puts it right by itself |
| Connect to Mwakete: a code was emailed, but none arrives | Spam folder first. Otherwise the email of that Mwakete account was never confirmed: mwakete.com then sends nothing, and says the same as always so that nobody can find out which emails have an account. The sign-in link and "Forgot password" send nothing either. Create account on mwakete.com with the same email and its code confirms the account; the store is kept. |
| Connect to Mwakete: "Sign-in failed - please try again" | Mwakete's server checks the sign-in with the key in its Script Property `FIREBASE_API_KEY`. The POS web key only works from the POS web address, so Google refuses it from a server. In Google Cloud (project `mwakete-pos`) make a second API key, with no website restriction and limited to the Identity Toolkit API, and put it in that Script Property. Never put that key in this repository, in the app or in a chat. No deploy is needed. This was the cause on 31 December 2026: the owner put in a second key and it connected. Checked before: the POS web key answers from the POS web address and gets a 403 from a server; the project name on mwakete.com is right and both settings are filled in; the steps after this check work (`tests/integration/connect.integration.js`). If the message says a code was emailed and none comes, the Mwakete account's email was never confirmed on mwakete.com. |
| The activity log says "Cloud copy: not enabled yet" | The cloud rules do not have the activity log yet. Publish the current `firestore.rules` (Firebase console, Firestore, Rules). Nothing is lost: the log stays on the device and is sent afterwards. Selling and syncing are not affected. |
| A sale shows "refused by the cloud" | The rules refused a field. Open the sale details; fix the cause (for example a very old device clock) and Retry. The sale is still safe on the device. |
| Cashier cannot see Products / Purchasing | By design. Only the owner and managers (and inventory staff for products) can manage them. |
| "Your staff role cannot make sales" | The owner gave this account the Inventory or Auditor role. Ask the owner to change it in Staff. |
| Forgot the lock PIN | Remove the site data for the app in the browser, or restore from a backup after clearing it. Sales not yet synced are lost if you clear data without a backup, so make a backup first if the screen can still be used. |
| The app shows an old version | A banner offers "Reload now" when a new version is ready. Or close all tabs of the app and open it again. |
| Camera scan button missing | The browser has no barcode detector (works on Chrome for Android). Use a barcode scanner or type the code. |
| "Storage not guaranteed" | Press "Ask the browser to keep my data" in Setup, install the app to the home screen, and make regular backups. |
| Counts look wrong across devices | Tills share a count only when each is linked to your mwakete.com store with Share stock on: link them in Business setup, Mwakete store. A till with online products that does not share says so on Quick sale. Then do one stock take. Without a mwakete.com store each device counts for itself: count on each. |
| Support | Backup and Support panel -> Copy support details (no sales or names are included). |

## Rollback of risky changes
- **Web API key restriction:** `apikeys.googleapis.com` -> key "Browser key (auto created by Firebase)" -> set `browserKeyRestrictions` back to `{}` (the original state: no referrer limit). In the console: APIs and Services -> Credentials -> that key -> Application restrictions -> None.
- **Firestore rules:** `git checkout <earlier commit> -- firestore.rules` then `firebase deploy --only firestore:rules`.
- **Hosting:** Firebase console -> Hosting -> release history -> Roll back to a previous version.
- **A bad app release on devices:** deploy a fixed version; the update banner asks each device to reload. Raise the number in `service-worker.js` (`CACHE`) with every release.

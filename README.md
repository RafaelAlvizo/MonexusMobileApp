# Monexus Mobile

An installable phone companion to Monexus Desktop. Sign in with an existing verified and approved workspace account. **Explore the app preview** opens a separate, in-memory workspace with fictional conversations and meetings.

## On your phone

- **Inbox** groups calls, messages, mentions, GitHub activity and eligible EOD notifications by day. Filter by category or unread status, mark displayed activity as read, or tap through to the conversation or meeting.
- **Chats** supports authorized channels, direct messages, text replies, attachments and earlier messages. Use the compose button to start a direct message.
- **Calendar** displays invitations in month and agenda views. Open a scheduled meeting and choose **Add to calendar** for an iCalendar file or Google Calendar. Scheduled times use the phone’s time zone. Incoming call alerts open the invitation. Audio and video calls take place in Desktop.
- **Workspace** provides read access to notes, documentation, Drive and EOD reports through Monexus permissions.
- The avatar opens installation instructions, phone alert controls and sign-out. On iPhone or iPad running iOS/iPadOS 16.4 or later, add the app to the Home Screen and open that installation before enabling alerts. On Android, install from a browser with Web Push support. [WebKit Home Screen push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

## Run locally

Use Node 22.12 or later and npm.

~~~sh
npm ci
npm run dev
~~~

The preview works without credentials. For workspace sign-in, copy **.env.example** to **.env.local** and fill in the public Firebase Web SDK values from the same project used by Desktop. The desktop checkout defines them in **src/cloud.mjs**. The region is **us-central1**. Build-time variables belong to the web client. Keep service-account credentials, webhook secrets and private keys in their backend environment.

~~~sh
npm test
npm run build
npm run preview
~~~

Serve the generated **dist/** directory on HTTPS. The web manifest, worker, icons and hash routes support both a domain root and a project subdirectory. Add the host to your Firebase Authentication authorized domains and any web API key origin restrictions in your project. The worker caches the application shell. Reading and sending live workspace content requires a connection.

## Connect installed-device alerts

1. Use the existing Monexus Firebase project with its Desktop workspace callable, Realtime Database, Firestore access rules and GitHub event integration. This client uses the same approved membership, notes sharing, message permissions, meeting invitations, library access and EOD visibility.
2. In Firebase project settings, open **Cloud Messaging → Web Push certificates**. Generate or select a key pair and put its **public** key in **VITE_FIREBASE_VAPID_KEY**. Enable the FCM Registration API if required for the project. Rebuild the web client after setting the key. [Firebase web messaging setup](https://firebase.google.com/docs/cloud-messaging/web/get-started)
3. From this repository, install and deploy the mobile Functions codebase to the same project using a Firebase CLI session with deployment access. The runtime is Node 22. This deployment target contains only the device-registration callable and the two mobile push triggers.

   ~~~sh
   npm ci --prefix functions
   firebase deploy --only functions:monexus-mobile --project YOUR_WORKSPACE_PROJECT_ID
   ~~~

4. Open the installed HTTPS app, sign in and tap the avatar → **Enable phone alerts**. Close the app. From a second approved account, send a direct message and initiate an instant meeting. A configured GitHub repository event can exercise the third notification type. Tap each alert to open its destination.

**Delivery.** The desktop backend already produces authorized per-member inbox records for enabled message and GitHub events. The mobile trigger sends eligible alerts using those records. A second trigger reads new instant meetings and alerts invited members during the first minute, excluding the host. Delivery respects desktop banner preferences, member overrides and manual Offline or Do Not Disturb. Push payloads carry a category and an internal destination. Message bodies, meeting titles and repository content are loaded after sign-in. Phone alerts use system notifications. Presentation and sound follow the phone’s notification settings.

**Storage.** The Functions store opt-in device registrations in the server-only **mobilePushDevices** collection. The existing desktop Firestore rules deny direct client access there. Signing out removes the local recipient binding and requests token revocation. The server also removes tokens rejected as unregistered by FCM.

## Local integration checks

The web client supports the Desktop emulator project in development. Start its Auth, Firestore, Realtime Database and Functions emulators, set **VITE_USE_EMULATORS=1**, set **VITE_FIREBASE_PROJECT_ID=demo-monexus**, and use that project's web configuration and **https://demo-monexus-default-rtdb.firebaseio.com** for the database URL. Emulated endpoints are loopback on ports 9099, 8080, 9000 and 5001. Production builds always use the configured live services.

The Node tests cover event filtering, delivery policy, lock-screen privacy, notification routing, calendar escaping and safe document links.

# Monexus Mobile

An installable phone companion to Monexus Desktop. Sign in with an existing verified and approved workspace account. **Explore the app preview** opens a separate, in-memory workspace with fictional conversations and meetings.

## On your phone

- **Inbox** shows the next scheduled meeting and a link to the full agenda, followed by GitHub pull request and push updates grouped by day. Review unread updates, mark displayed updates as read, or tap an update for details.
- **Chats** shows the latest message in each conversation and supports authorized channels, direct messages, text replies, attachments and earlier messages. Use the compose button to start a direct message.
- **Calendar** displays invitations in month and agenda views. Open a scheduled meeting and choose **Add to calendar** for an iCalendar file or Google Calendar. Scheduled times use the phone’s time zone. Incoming call alerts open the invitation. Audio and video calls take place in Desktop.
- **Workspace** lets you edit your own notes and read notes shared with you, documentation, Drive files and EOD reports.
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

Open Monexus from the phone's Home Screen, sign in, and tap the avatar → **Enable phone alerts**. Allow the system prompt. **Send a test alert** checks delivery to that installation. The installed app requests its public signing key directly from the workspace service. Members only need to grant notification permission.

The backend uses standard encrypted Web Push. The browser supplies its push subscription, and the Firebase callable binds that subscription to the verified, approved member. Desktop's authorized message and GitHub inbox events and new scheduled meeting or instant call invitations trigger delivery. Call invitations expire after one minute. Use the avatar’s Phone alerts settings to choose GitHub updates, chats and mentions, scheduled invitations, and incoming calls across your linked phones. Workspace and member delivery preferences still apply. Phone alerts include the sender, conversation and message preview, the caller and meeting title, or the GitHub action and update details. The phone’s notification settings control lock-screen previews.

### Backend provisioning

The Monexus deployment stores its private P-256 signing key in Secret Manager as **MONEXUS_MOBILE_PUSH_SIGNING_KEY**. Each mobile Function uses the same version. Keep that key stable across releases so installed phones retain their subscriptions. For a new project, install the Functions dependencies, then generate the server key once directly into Secret Manager. The web client needs only its regular Firebase web app configuration.

~~~sh
cd functions
npm ci
node -e "process.stdout.write(require('web-push').generateVAPIDKeys().privateKey)" | gcloud secrets create MONEXUS_MOBILE_PUSH_SIGNING_KEY --data-file=- --replication-policy=automatic --project YOUR_WORKSPACE_PROJECT_ID
cd ..
firebase deploy --only functions:monexus-mobile --project YOUR_WORKSPACE_PROJECT_ID
~~~

The Functions store opt-in subscriptions in the server-only **mobilePushDevices** collection. Existing workspace Firestore rules deny client access there. Sign-out clears the local recipient binding, unsubscribes the phone and requests server removal. Expired subscriptions are retired on delivery.

## Local integration checks

The web client supports the Desktop emulator project in development. Start its Auth, Firestore, Realtime Database and Functions emulators, set **VITE_USE_EMULATORS=1**, set **VITE_FIREBASE_PROJECT_ID=demo-monexus**, and use that project's web configuration and **https://demo-monexus-default-rtdb.firebaseio.com** for the database URL. Emulated endpoints are loopback on ports 9099, 8080, 9000 and 5001. Production builds always use the configured live services.

The Node tests cover GitHub inbox filtering, note revisions, message previews, push permissions and recipient binding, notification details and routing, calendar escaping and safe document links.

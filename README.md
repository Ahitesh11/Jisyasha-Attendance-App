<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/4d203e10-faed-4e17-a11c-9e7f8e553ac4

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

Open http://localhost:3000 for the main app.

## Try the demo

Run `npm run demo` and open http://localhost:3001. Create a temporary admin account to view the seeded staff and attendance. To try staff check-in and check-out, set a Staff Test PIN during setup, then sign in as `JIG001` with that PIN.

Demo records and changes are stored in memory and reset when the demo restarts.

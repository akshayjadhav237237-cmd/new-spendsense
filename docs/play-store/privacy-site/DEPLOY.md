# Put the privacy page online

1. Sign in at vercel.com, choose Add New → Project and import this repository.
2. Set **Root Directory** to `docs/play-store/privacy-site`, leave the framework as Other, and press Deploy.
3. Open the address in a private window, then paste it into Play Console → App content → Privacy policy.

If the page asks visitors to sign in, turn off Deployment Protection for production in the Vercel project settings. Google needs a public address with no login.

The page is one file with no scripts and no outside requests, so any static host works. When the policy changes, edit `PRIVACY.md`, then run `npx tsx scripts/play-store/build-privacy-page.ts` to rebuild `index.html`. Change the policy text inside the app too. `npx tsx scripts/play-store/check-docs.ts` fails if the page and `PRIVACY.md` differ.

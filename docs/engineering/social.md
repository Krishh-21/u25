# Connect Instagram and YouTube

Neither official API charges per call for what Featfolk uses. Google limits usage with a daily quota and Meta with rate limits. Hosting, a domain and any review paperwork are separate. Checked on 22 December 2026.

| Method | API fee | Works on this computer | Needed for any member to use it |
| --- | --- | --- | --- |
| YouTube with Google | None listed. A channel lookup costs 1 of 10,000 free daily units per page. | Yes, for up to 100 test users you name | Public HTTPS site and Google's app verification |
| Instagram login | None listed | No. Set up on a public HTTPS site | Meta App Review and Business Verification |
| Instagram by DM | None listed | No. Meta must reach the webhook | As above, plus a professional account that receives the messages |

Until these are active, Featfolk's manual name-and-link check needs no API. It appears as a separate badge.

## Try real YouTube on this computer

1. Double-click [Connect YouTube.cmd](../../Connect%20YouTube.cmd), or run `npm run youtube`. The first run creates a private `.env.youtube` file with a generated encryption key and tells you what is missing.
2. In [Google Cloud Console](https://console.cloud.google.com/) create a project for Featfolk. Enable **YouTube Data API v3**.
3. Open **Google Auth Platform**. Choose an **External** audience, keep the status on **Testing** and add your own Google address under **Test users**. Under **Data access** add `https://www.googleapis.com/auth/youtube.readonly`.
4. Under **Clients** create a **Web application**. Add this exact authorized redirect URI:

   ```text
   http://localhost:4176/api/v1/me/social/return/youtube
   ```

5. Paste the client ID and client secret into `.env.youtube`. Never send that file to anyone or commit it.
6. Run the shortcut again and open `http://localhost:4176`. Create an account, then choose **Connect an account**. Google warns that it hasn’t verified the app. That is expected for your own test app, and only your listed test users can continue.

This is the one local site for everything. Sample creators and brands sit beside the accounts you create, it listens only on this computer, and it uses `data/featfolk-local.sqlite`. Sample accounts only practise with made-up Instagram and YouTube links, which only sample accounts can see. An account you create connects to YouTube through Google, and Instagram stays off for it until the public setup below. Once `.env.youtube` holds both values, [Start Featfolk.cmd](../../Start%20Featfolk.cmd) opens this site too. Run `"Start Featfolk.cmd" practice` for the practice demo on port 4173, which never contacts Google. Google ends test authorizations after seven days, so a test link then has to be connected again.

## Turn it on for a public site

Complete the [deployment guide](deploy.md) first. Replace `https://YOUR-SITE` below with the exact `PUBLIC_ORIGIN`. Put values in the private production environment and leave unused groups out. A partly filled group stops startup.

### YouTube

- Use a separate Google project for the live site, with redirect URI `https://YOUR-SITE/api/v1/me/social/return/youtube`.
- Set `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `FEATFOLK_SOCIAL_KEY`. The key is 32 random bytes in hex. Keep it unchanged while any YouTube link exists.
- Publish the consent app and submit it for verification before opening it to members. Google shows a warning screen and caps new users at 100 until sensitive access is approved.

### Instagram login

- Create a Meta app with the Instagram API and **Instagram login**. Add redirect URI `https://YOUR-SITE/api/v1/me/social/return/instagram`.
- Set the deauthorize callback to `https://YOUR-SITE/api/v1/webhooks/instagram/deauthorize` and the data deletion callback to `https://YOUR-SITE/api/v1/webhooks/instagram/deletion`.
- Set `INSTAGRAM_CLIENT_ID` and `INSTAGRAM_CLIENT_SECRET` from the Instagram app settings. The only permission used is `instagram_business_basic`.
- Members need a creator or business account. Standard Access covers only people with a role on the app. Request Advanced Access before inviting other creators.

### Instagram by DM

- Use an Instagram professional account you control. Set `INSTAGRAM_INBOX_ID`, `INSTAGRAM_INBOX_USERNAME` and `INSTAGRAM_INBOX_TOKEN` for it. The access token expires, so renew it on Meta's schedule.
- Set `INSTAGRAM_WEBHOOK_SECRET` to the app secret Meta signs notifications with, and `INSTAGRAM_VERIFY_TOKEN` to a separate random value.
- Subscribe `https://YOUR-SITE/api/v1/webhooks/instagram` to `messages`. This also needs the Instagram messaging permission.

## What a link proves

The member had access to that account at that time. It does not prove legal identity, since managers can share access. Featfolk stores no passwords or Instagram login tokens. Google access is encrypted, read-only and withdrawn on disconnect. A link expires after at most 28 days.

## Sources

- [YouTube quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
- [Google redirect rules](https://developers.google.com/identity/protocols/oauth2/web-server), [test users and expiry](https://support.google.com/cloud/answer/15549945), [unverified apps](https://support.google.com/cloud/answer/7454865)
- [Instagram platform access levels](https://developers.facebook.com/documentation/instagram-platform/overview), [Instagram login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login)

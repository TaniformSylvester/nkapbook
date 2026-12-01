/** Robots that fetch a link to build a chat preview (or index it). They must never see member data. */
const PREVIEW_BOTS = /WhatsApp|facebookexternalhit|Facebot|meta-externalagent|TelegramBot|Twitterbot|Slackbot|Discordbot|LinkedInBot|SkypeUriPreview|Pinterest|redditbot|Applebot|Googlebot|bingbot|Snapchat|viber|Line\/|Embedly|Iframely/i;

export const isPreviewBot = (ua: string | null | undefined) => !!ua && PREVIEW_BOTS.test(ua);

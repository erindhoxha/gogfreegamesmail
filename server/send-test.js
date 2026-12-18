// Checks the Mailjet setup and sends a test email to TEST_RECIPIENT only. Nothing is sent to
// the list and no campaign draft is created, so it's safe to run at any time.
//
// 1. Looks up MJ_CONTACT_LIST_ID (read only): checks the API keys and the list ID.
// 2. Builds the email from a real GOG game, marked as a test, and sends it from MJ_FROM_EMAIL
//    to TEST_RECIPIENT: checks the sending domain and how the email looks in a real inbox.
//
// Usage: node server/send-test.js [productId]   (default: Rayman Origins)
require("dotenv").config();

const Mailjet = require("node-mailjet");
const { buildHtml, buildText } = require("./email");
const { _internal: gog } = require("./gog");
const { requireEnv } = require("./draft-digest");

const DEFAULT_PRODUCT = "1207659234";

async function main() {
  const mailjet = Mailjet.apiConnect(requireEnv("MJ_APIKEY_PUBLIC"), requireEnv("MJ_APIKEY_PRIVATE"));
  const listId = requireEnv("MJ_CONTACT_LIST_ID");

  const list = await mailjet.get("contactslist", { version: "v3" }).id(listId).request();
  const info = list.body.Data[0];
  console.log(`Mailjet keys work. List ${listId}: "${info.Name}", ${info.SubscriberCount} subscriber(s).`);

  const productId = process.argv[2] || DEFAULT_PRODUCT;
  const product = await gog.fetchProduct(productId);
  if (!product) throw new Error(`GOG product ${productId} not found`);
  const entry = (await gog.fetchCatalogEntry(productId, product.title)) || { id: productId, title: product.title, slug: product.slug };
  const game = {
    ...gog.toGame(entry, { description: gog.descriptionOf(product), source: "test" }),
    note: "TEST EMAIL: this game is not free right now",
  };

  const to = requireEnv("TEST_RECIPIENT");
  const res = await mailjet.post("send", { version: "v3.1" }).request({
    Messages: [
      {
        From: { Email: requireEnv("MJ_FROM_EMAIL"), Name: process.env.MJ_FROM_NAME || "GOG Free Games Mail" },
        To: [{ Email: to }],
        Subject: `[TEST] Claim on GOG: ${game.title}`,
        HTMLPart: buildHtml([game]),
        TextPart: buildText([game]),
      },
    ],
  });
  const status = res.body.Messages?.[0]?.Status;
  if (status !== "success") throw new Error(`Mailjet didn't accept the test email: ${JSON.stringify(res.body)}`);
  console.log(`Test email "${game.title}" sent from ${requireEnv("MJ_FROM_EMAIL")} to ${to}.`);
}

main().catch((error) => {
  console.error(error.response?.data ? JSON.stringify(error.response.data) : error.message);
  process.exit(1);
});

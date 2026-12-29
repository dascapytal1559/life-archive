// How each site that takes a card's number and PIN is asked for its balance: the page, the boxes by their labels, the
// button, and the shape of what is typed. A recipe belongs to the registry's merchants (vault/merchants.json, the ones
// it marks "auto"): recipes.test.ts holds the two together. One recipe, a site's, serves every merchant that site checks.

export interface Recipe {
  /** The site, which the budget is kept per (budget.ts): one at a time, whichever merchant's card it is. */
  readonly site: string;
  /** The page the form is on: exactly this origin and path, or nothing is typed. */
  readonly origin: string;
  readonly path: string;
  readonly numberLabel: string;
  readonly pinLabel: string;
  readonly button: string;
  /** The number's digits the box takes (its last ones, for an eGift card's longer number), and the PIN's. */
  readonly numberDigits: number;
  readonly pinDigits: number;
  /** The registry ids of the merchants this site checks. */
  readonly merchants: readonly string[];
}

/** giftcards.com.au (Coles' group's), whose form asks for 17 digits ("last 17 digits if it's an eGift Card") and a 4-digit PIN. */
const GIFTCARDS_COM_AU: Recipe = {
  site: "giftcards.com.au",
  origin: "https://www.giftcards.com.au",
  path: "/CheckBalance",
  numberLabel: "Card Number (17 digits)",
  pinLabel: "PIN (4 digits)",
  button: "Check card balance",
  numberDigits: 17,
  pinDigits: 4,
  merchants: ["coles", "coles-group-myer", "kmart", "target", "liquorland", "first-choice", "vintage-cellars"],
};

export const RECIPES: readonly Recipe[] = [GIFTCARDS_COM_AU];

/** The recipe for the registry's merchant `id`, or undefined when no site is known to check it. */
export const recipeFor = (merchantId: string | null): Recipe | undefined => RECIPES.find((recipe) => recipe.merchants.includes(merchantId ?? ""));

export const addressOf = (recipe: Recipe): string => `${recipe.origin}${recipe.path}`;

/** What is typed from a card's number and PIN, or why the card cannot be asked: a number shorter than the box's, a PIN of other digits. */
export function shapeSecrets(recipe: Recipe, secrets: { readonly card_number: string | null; readonly pin: string | null }):
  { readonly number: string; readonly pin: string } | { readonly problem: string } {
  const digits = (secrets.card_number ?? "").replace(/\D/g, "");
  const pin = (secrets.pin ?? "").trim();
  if (digits.length < recipe.numberDigits) return { problem: `The card number has fewer than the ${recipe.numberDigits} digits ${recipe.site} asks for.` };
  if (!new RegExp(`^\\d{${recipe.pinDigits}}$`).test(pin)) return { problem: `The PIN is not the ${recipe.pinDigits} digits ${recipe.site} asks for.` };
  return { number: digits.slice(-recipe.numberDigits), pin };
}

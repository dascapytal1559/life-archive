// A test's TLDR, on its card (HealthView.tsx): what it measures, then what its latest result means against its range, in
// a few short plain sentences. The result's part is worked out from the latest one each time, never written for it, so it
// stays true when another arrives. It names no cause or condition behind a result, and neither alarms nor gives an
// all-clear. A test gains one by an entry in WHAT (an allergen's, in ALLERGENS); only the sample's own quality has none.
//
// What each line says was checked against MedlinePlus's lab test pages (medlineplus.gov/lab-tests), and where those say
// nothing of it, against the NIH (zinc), the EPA (mercury), the WHO (lead), Healthdirect (BMI), the ISCD (bone density
// Z-scores), ASCIA and the AAFA (allergens), and the European STI guidelines' 2018 statement (mycoplasma and ureaplasma).

import { within, type HealthPoint, type HealthTest } from "../wire.ts";

const WHAT: Record<string, string> = {
  // Heart and cholesterol
  cholesterol: "All the cholesterol in your blood, the good and bad kinds together.",
  triglycerides: "Fat in your blood that your body burns for energy. It rises after a meal.",
  hdl: "The “good” cholesterol, which carries cholesterol back to the liver.",
  ldl: "The “bad” cholesterol, which can build up in artery walls.",
  "non-hdl": "Total cholesterol minus the “good” HDL: every kind that can build up in arteries.",
  "chol-hdl": "Total cholesterol divided by the “good” HDL. Lower is better.",
  apob: "A protein found once on every “bad” cholesterol particle, so it counts them.",
  lpa: "A kind of “bad” cholesterol set by your genes, so it changes little over time.",
  homocysteine: "An amino acid that B vitamins help your body clear.",
  crp: "A protein your liver makes when there is inflammation in your body.",
  "bp-systolic": "The pressure in your arteries when your heart beats: the top number.",
  "bp-diastolic": "The pressure in your arteries between beats: the bottom number.",
  // Blood sugar
  "glucose-fasting": "Your blood sugar after a night without food.",
  "glucose-random": "Your blood sugar at that moment, which depends on when you last ate.",
  hba1c: "Your average blood sugar over the past two to three months.",
  "glucose-average": "Your average blood sugar over two to three months, worked out from HbA1c.",
  "insulin-fasting": "The hormone that moves sugar from your blood into your cells, measured before eating.",
  // Blood count
  haemoglobin: "The protein in red cells that carries oxygen around your body.",
  haematocrit: "How much of your blood is red cells.",
  "red-cells": "How many red cells your blood has to carry oxygen.",
  mcv: "The average size of your red cells.",
  mch: "How much haemoglobin, which carries oxygen, the average red cell holds.",
  mchc: "How tightly haemoglobin, which carries oxygen, is packed into your red cells.",
  rdw: "How much your red cells differ in size.",
  platelets: "Tiny cells that clump together to stop bleeding.",
  "white-cells": "All the cells in your blood that fight infection.",
  neutrophils: "The most common white cells, your main defence against infection.",
  lymphocytes: "White cells that make antibodies and kill infected cells.",
  monocytes: "White cells that kill germs and clear away dead cells.",
  eosinophils: "White cells that fight parasites and take part in allergies.",
  basophils: "White cells that take part in allergic reactions.",
  esr: "How fast red cells sink in a tube. They sink faster when there is inflammation.",
  // Iron and vitamins
  iron: "The iron in your blood at that moment. It goes up and down through the day.",
  transferrin: "The protein that carries iron in your blood. It tends to rise when iron stores are low.",
  tibc: "How much iron your blood could carry. It tends to rise when iron stores are low.",
  "transferrin-saturation": "How much of your blood's iron carrier is loaded with iron.",
  ferritin: "How much iron your body has stored. Inflammation can raise it.",
  b12: "A vitamin that keeps nerves and blood cells healthy.",
  "active-b12": "The part of your vitamin B12 that your cells can use.",
  folate: "Vitamin B9, which your body needs to make new cells.",
  "vitamin-d": "Helps your body take in calcium for bones. Your skin makes it in sunlight.",
  zinc: "A mineral that helps you fight infection and heal wounds.",
  // Kidneys and salts
  sodium: "A salt that helps control how much fluid is in your body.",
  potassium: "A salt that your heart, nerves and muscles need to work.",
  chloride: "A salt that helps control how much fluid is in your body.",
  bicarbonate: "Helps keep the acid in your blood balanced.",
  "anion-gap": "Worked out from the salts in your blood, to check its acid balance.",
  urea: "Waste from breaking down protein, which your kidneys remove.",
  creatinine: "Waste from your muscles, which your kidneys remove. More muscle makes more of it.",
  egfr: "An estimate of how well your kidneys filter your blood.",
  "cystatin-c": "A protein your kidneys remove. Muscle affects it less than creatinine.",
  urate: "Waste your kidneys remove. Too much can form crystals in joints.",
  calcium: "A mineral that your nerves, muscles and heart need, stored in bones.",
  "calcium-adjusted": "Your calcium, allowing for albumin, the protein that carries much of it.",
  phosphate: "A mineral that builds bones and teeth and helps make energy.",
  magnesium: "A mineral that your muscles, nerves and heart need to work.",
  // Liver and proteins
  bilirubin: "Yellow waste from old red cells, which your liver removes.",
  alp: "An enzyme found mostly in the liver, bile ducts and bones.",
  alt: "An enzyme found mainly in the liver. It leaks into blood when liver cells are damaged.",
  ast: "An enzyme from the liver, heart and muscles. Exercise can raise it.",
  ggt: "An enzyme found mainly in the liver. Alcohol can raise it.",
  ld: "An enzyme in almost every tissue, which leaks into blood when cells are damaged.",
  "total-protein": "All the protein in your blood: albumin and globulins together.",
  albumin: "The main protein in your blood, made by the liver. It keeps fluid in your blood vessels.",
  globulin: "The proteins in your blood other than albumin, antibodies among them.",
  // Hormones and thyroid
  testosterone: "A sex hormone that helps with muscle, bone and sex drive. Highest in the morning.",
  "free-testosterone": "The testosterone that is not bound to proteins, so your body can use it.",
  shbg: "A protein that holds on to sex hormones, so less of them is free to work.",
  fsh: "A hormone that tells ovaries to prepare eggs, or testes to make sperm.",
  lh: "A hormone that tells ovaries to release an egg, or testes to make testosterone.",
  prolactin: "The hormone behind breast milk, which everyone has some of. Stress can raise it a little.",
  oestradiol: "The main form of oestrogen, which both sexes make.",
  "dhea-sulphate": "A hormone from the adrenal glands, which falls as you age.",
  "cortisol-pm": "Stress hormone, highest in the morning.",
  tsh: "The hormone that tells your thyroid to work. It rises when thyroid hormone is low.",
  psa: "A protein made by the prostate. It tends to rise with age.",
  // Heavy metals
  lead: "A toxic metal, found in some old paint, pipes and dust.",
  mercury: "A toxic metal that reaches most people through fish.",
  // Body
  weight: "Everything together: fat, muscle, bone and water.",
  bmi: "Your weight for your height. It cannot tell fat from muscle.",
  "body-fat": "How much of your weight is fat.",
  "lean-mass": "Your body without its fat and bone: muscle, organs and water.",
  "vat-mass": "Fat around the organs in your belly, as the scan estimates it.",
  "android-gynoid": "Fat around your waist compared with fat around your hips.",
  almi: "Lean tissue, mostly muscle, in your arms and legs for your height.",
  "bmd-z-spine": "Bone density in your lower spine, compared with people your age. Zero is average.",
  "bmd-z-neck-left": "Bone density at the top of your left thigh bone, compared with people your age. Zero is average.",
  "bmd-z-neck-right": "Bone density at the top of your right thigh bone, compared with people your age. Zero is average.",
  "bmd-z-hip-left": "Bone density across your left hip, compared with people your age. Zero is average.",
  "bmd-z-hip-right": "Bone density across your right hip, compared with people your age. Zero is average.",
  "bmd-z-total": "Bone density across your whole body, compared with people your age. Zero is average.",
  // Allergy: the skin prick's controls
  "spt-histamine": "A control that should raise a bump, to show your skin can react.",
  "spt-negative": "A control that should raise no bump, to compare the others with.",
  // Infection screens
  "hbsab-level": "How many antibodies you have against hepatitis B, from a vaccine or a past infection.",
  hbsab: "Looks for antibodies that protect you from hepatitis B.",
  hbsag: "Looks for part of the hepatitis B virus, a sign of infection now.",
  "hcv-ab": "Looks for antibodies to hepatitis C, from an infection now or in the past.",
  hiv: "Looks for HIV and for antibodies to it.",
  syphilis: "Looks for antibodies to syphilis, from an infection now or in the past.",
  chlamydia: "Looks in urine for the bacteria that cause chlamydia.",
  gonorrhoea: "Looks in urine for the bacteria that cause gonorrhoea.",
  "urine-mycoplasma": "Looks in urine for two kinds of bacteria that many healthy people carry.",
  "swab-culture": "Grows what is on a swab, to look for germs that cause infection.",
};

const FOOD = "A food that some people are allergic to.";

/** What each allergen is, for its blood test ("ige-<allergen>") and its skin prick ("spt-<allergen>"). */
const ALLERGENS: Record<string, string> = {
  "rye-grass": "A common lawn and pasture grass. Its pollen flies in spring and summer.",
  "bahia-grass": "A warm-climate pasture grass. Wind spreads its pollen.",
  "bermuda-grass": "A warm-climate lawn grass, also called couch. Wind spreads its pollen.",
  "timothy-grass": "A cool-climate hay grass. Wind spreads its pollen.",
  birch: "A tree that sheds its pollen in spring.",
  olive: "A tree that sheds its pollen in spring.",
  cypress: "A tree that starts to shed its pollen in winter.",
  plantain: "A common lawn weed. Its pollen flies in spring and summer.",
  ragweed: "A weed that sheds its pollen from late summer.",
  "dust-mite": "Tiny creatures that live in bedding, carpet and soft furniture.",
  "dust-mite-farinae": "Tiny creatures that live in bedding, carpet and soft furniture.",
  cat: "Proteins in a cat's skin flakes, saliva and urine.",
  dog: "Proteins in a dog's skin flakes, saliva and urine.",
  horse: "Proteins in a horse's skin flakes, saliva and urine.",
  alternaria: "A mould that grows on dead plants, mostly outdoors.",
  aspergillus: "A mould found in soil, compost and damp buildings.",
  cladosporium: "The most common mould in outdoor air.",
  "cows-milk": FOOD, soybean: FOOD, "egg-white": FOOD, "egg-yolk": FOOD, wheat: FOOD, sesame: FOOD, peanut: FOOD, almond: FOOD, hazelnut: FOOD,
  "brazil-nut": FOOD, cashew: FOOD, walnut: FOOD, pecan: FOOD, pistachio: FOOD, oyster: FOOD, salmon: FOOD, shrimp: FOOD,
};

type Told = Pick<HealthTest, "key" | "points" | "screen" | "treatment">;

/** The TLDR of `test` as its latest result stands, or null for a test that has none. */
export function tldrOf(test: Told): string | null {
  const allergen = ALLERGENS[test.key.replace(/^(ige|spt)-/, "")];
  const what = WHAT[test.key] ?? allergen;
  if (!what) return null;
  const latest = test.points.at(-1)!;
  const means = test.screen ? screened(test.screen, latest) : WHAT[test.key] ? measured(test.key, latest) : reacted(test, latest);
  return means ? `${what} ${means}` : what;
}

/** Where a number stands in the range it was judged by, or null when nothing judged it. */
function standingOf({ value, limits, status }: HealthPoint): "over" | "under" | "edge" | "in" | null {
  if (value === null || !limits || status === "unjudged") return null;
  if (within(value, limits)) return status === "edge" ? "edge" : "in";
  return limits.high !== null && value >= limits.high ? "over" : "under";
}

const STANDS = { over: "above the range", under: "below the range", edge: "in range, but close to a limit", in: "in range" };

function measured(key: string, latest: HealthPoint): string | null {
  const standing = standingOf(latest);
  if (!standing) return null;
  const inside = standing === "in" || standing === "edge";
  if (key === "spt-histamine" || key === "spt-negative") return `Your latest result is ${inside ? "" : "not "}as expected.`;
  const stands = `Your latest result is ${latest.status === "mild" ? "mildly " : ""}${STANDS[standing]}.`;
  const early = key === "cortisol-pm" ? earlySample(latest) : null;
  return early ? `${stands} ${early}` : stands;
}

/** An allergen's: a reaction shows antibodies to it, which someone with no symptoms can have; one under treatment is known to matter. */
function reacted(test: Told, latest: HealthPoint): string | null {
  const standing = standingOf(latest);
  if (!standing) return null;
  if (standing !== "over") return "Your latest result is negative.";
  return test.treatment ? "Your latest result is positive." : "Your latest result is positive, which shows sensitivity but does not prove an allergy.";
}

function screened(screen: NonNullable<HealthTest["screen"]>, { status }: HealthPoint): string | null {
  if (status === "unjudged") return null;
  if (screen.shown === "Immune") return status === "in" ? "Your latest result shows you are immune." : "Your latest result found none.";
  return status === "in" ? "Your latest result is negative." : "Your latest result is positive.";
}

/**
 * Cortisol peaks at about 08:30 and is lowest at about midnight (Debono et al. 2009, doi:10.1210/jc.2008-2380), and an
 * afternoon range is set on samples from late in the afternoon (Roche's for Cortisol II: 16:00 to 20:00). So a sample
 * from before this hour, well short of that, tends to read higher than the range expects, wherever it stands.
 */
const EARLY_BEFORE = 15;

function earlySample({ note }: HealthPoint): string | null {
  const [, time, hour] = note?.match(/Collected at ((\d{1,2}):\d{2})/) ?? [];
  return time !== undefined && Number(hour) < EARLY_BEFORE ? `Samples as early as ${time} tend to read higher than later ones.` : null;
}

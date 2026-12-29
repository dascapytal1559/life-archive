// The archive's one declared list of mock data: the invented people, handles, places and group titles that tests,
// fixtures and the testing data are made of. A person is any of FIRST_NAMES with any of LAST_NAMES, one of WHOLE_NAMES,
// or one word from SINGLE_NAMES or NICKNAMES. Every model privacy review is given this file's lists (the life-archive
// policy's name file), a module's release that does not ship it included, with PUBLIC_FIGURES and STAND_INS below for
// what they are: what is on them is mock data, and anything off them is still judged normally. Never put a real
// person's name here. A test that needs a new name, handle, place or group title adds it here first;
// madeUpNames.test.ts holds the tests and fixtures to these lists.

/** The made-up crowd's first names (crowd.ts), in the order its seeded picks depend on. */
export const CROWD_FIRST: readonly string[] = [
  "Ada", "Bruno", "Cleo", "Dev", "Esme", "Felix", "Gia", "Hugo", "Iris", "Jonah", "Kira", "Leo", "Mira", "Nico", "Orla",
  "Pax", "Quinn", "Rosa", "Sami", "Tess", "Uma", "Vik", "Wren", "Xavi", "Yara", "Zed", "Alba", "Bodhi", "Cass", "Dara",
  "Elio", "Fern", "Gus", "Hana", "Ivo", "Juno", "Kai", "Luz", "Milo", "Noor", "Otto", "Pia", "Rafe", "Sol", "Theo",
  "Vera", "Wim", "Yuki", "Zora", "Arlo",
];

/** The made-up crowd's last names (crowd.ts), in the order its seeded picks depend on. */
export const CROWD_LAST: readonly string[] = [
  "Sample", "Placeholder", "Example", "Testington", "Fictional", "Demo", "Madeup", "Notreal", "Standin", "Dummy",
  "Mockley", "Pretendo", "Fakeworth", "Imaginary", "Invent", "Synthetic", "Proxy", "Lorem", "Ipsum", "Quux",
];

/** The made-up crowd's own name, yours in it (crowd.ts). */
export const CROWD_SELF = "Riley Self";

/** Every made-up first name, and the nicknames made from them. */
export const FIRST_NAMES: readonly string[] = [
  ...CROWD_FIRST,
  "Addy", "Al", "Bea", "Ben", "Bo", "Cy", "Dana", "Dee", "Di", "Dora", "Eve", "Fay", "Hal", "Ida", "Ivy", "Jo", "Kiara", "Kim", "Lew",
  "Lu", "Mae", "Nia", "Ned", "Nora", "Nova", "Opal", "Pat", "Patrice", "Riley", "Rowan", "Rudi", "Ruth", "Sam", "Selma", "Sid",
  "Siv", "Tia", "Walt",
  "Ads", "Alex", "Alexia", "Cal", "Dot", "Ed", "Flo", "Émile", "José", "Mia", "Ryan", "Sasha", "Wally", "Zoë",
  "Cléo", "Dan", "Dannoxa", "Devon", "Elijah", "Elistro", "Fin", "Finn", "Gil", "Hanako", "Kip", "Mo", "Mowbray", "Qin",
  "Quo", "Rex", "Sal", "Sally", "Samuel", "Sunny", "Tam", "Tenvik", "Una", "Wen", "Wenjie", "Zoe",
];

/** Every made-up last name, many of them saying what the person is for in a test. */
export const LAST_NAMES: readonly string[] = [
  ...CROWD_LAST,
  "Answered", "Belt", "Bigchat", "Captain", "Edited", "Elsewhere", "Fakeley", "Far", "Fixture", "Grey", "Hand", "Hue", "Ink",
  "Kettle", "Key", "Longname", "Moxie", "Near", "New", "Newface", "Old", "Other", "Quiet", "Quill", "Renamed", "Roe", "Self",
  "Seller", "Smallchat", "Stranger", "Test", "Testperson", "Third", "Typing", "Unanswered", "Unlisted", "Vendorly", "Liu",
  "Glyn", "Jones", "Jr",
];

/**
 * Made-up names in other shapes: ones that read like anyone's, for tests of
 * short, common or non-Latin names, and the stand-ins the history rewrite
 * put where a real name was. Invented all the same.
 */
export const WHOLE_NAMES: readonly string[] = [
  "Ada Smith", "Al Bo", "Alex Tan", "Bartholomew Longname", "Bruno Pellegrini", "Bruno Ryan", "Dana Lee", "Dana Mae", "Di One",
  "Di Two", "Haruki Oda", "Jo Doe", "Joanna Draftly", "Kit Ng", "Li Li", "Maya Okafor", "Mia Wong", "Pat Doe", "Patrice Bligh",
  "Patrice Brook", "Quill Rowan", "Quinn Xavier", "Quinn Xavier Testperson", "Robert Bo", "Rowan Ryan", "Ryan Zhou",
  "Sam Quorvel Smith", "Sam Smith", "Sam Stone", "Sample Captain", "Seller Example", "Somebody Longname", "Stranger Example",
  "Testperson Quinn", "Tom Tom", "Xavier Testperson", "Zhou Fang", "Odd Name",
  "Alexia L", "José Ñúñez", "José Wu", "Ryan Li", "ＲＹＡＮ Ｌｉ", "Sam Belt Busy", "Sam Belt Quiet",
  "Ryan 周", "周伟", "周 伟", "伟哥", "陈五", "林小雨", "芳芳", "测试员", "赵小红", "张三", "李 小明",
  "山田 太郎", "さくら", "サクラ", "김 민준", "김민준", "민준",
];

/**
 * Not made up, and so in none of the lists above: public figures some tests name as their people (a name everyone
 * knows, belonging to no one in the archive). The review is told of them as public figures, which the policy allows.
 */
export const PUBLIC_FIGURES: readonly string[] = ["Ada Lovelace", "Bea Arthur", "Beatrice Arthur", "Bryan Johnson", "Cy Twombly"];

/**
 * Invented, but never one of the made-up names: the stand-ins the privacy scan's and the demo check's own tests put in a test
 * archive's dictionary to play a real person, which those checks must stop.
 */
export const STAND_INS: readonly string[] = ["Zelda Privateer"];

/** Made-up people known by one word alone, in no first-and-last pair (a chip's label, a comment's example). */
export const SINGLE_NAMES: readonly string[] = ["Adele", "Ana"];

/** Made-up nicknames, one word each, for the testing data's aliases (Ada Sample's "Addy", Cleo Example's "Clee"). */
export const NICKNAMES: readonly string[] = ["Addy", "Bee", "Clee", "Hu", "Sammy", "Tee"];

/**
 * Made-up handles and account names that are not simply built from the names above (ada_sample needs no entry), written
 * without their @: the friend map fixtures' accounts and the made-up creators of the inspirations fixtures.
 */
export const HANDLES: readonly string[] = [
  "abcwiggle", "afterhours.walks", "allenkey.comic", "ashglaze.collective", "backyardframer", "backyardpops",
  "barrel.cam", "betonquiet", "blackice.loops", "boxtown.play", "breathtype", "bruno_p", "brunop", "butterlayers",
  "calmcanine.school", "calmjar.co", "capelight.aerial", "cheesealarm", "chromeyesterday", "clayframe",
  "colourbowl.bar", "concreteline.pk", "condensation.press", "courtyardtree.arch", "crumbcinema", "crunchseason",
  "cutonaction", "deadfall.builds", "dev_t", "drainpipe.beats", "driftwood.kitchen", "drylineoffice", "drystone.days",
  "dusklines.anim", "easecurve", "eightbitbench", "emberhut", "emptyframe.studio", "example.kitchen", "fallow.days",
  "felix-made-up", "firstlight.miles", "firstwheels", "fluorescent.tables", "foamstudy", "foldaway.van", "foleyshed",
  "fpvquiet", "fridgecalendar", "frontbarrier", "frostytoddler", "glazegrid", "glazelayers.oil", "glowflow.arts",
  "goldseam.repair", "gouacheclock", "grainyfall", "greytide.prints", "gridhum", "handjoint.shop", "hayloft.fest",
  "hushwinter", "inkloop.daily", "invitationtoplay", "ironflow.daily", "kickflip.text", "kitchenkit.beats",
  "kites.made.up", "lastbowl.diaries", "lessroom", "littlehands.lab", "longexposure.loop", "longgrass.film",
  "longroad.audio", "longtake.loft", "loosewash", "lowbeam.tapes", "lowceiling.sessions", "lowflame.kitchen",
  "lunchboxlab", "lutlab", "made-up-discord", "made.up.potter", "made.up.vanlife", "made.up.weaver", "made_up_member",
  "meadowmotion", "minorseventh.club", "mistline.walks", "misty.slider", "modularmist", "mudpie.workshop", "neonfeet",
  "nightlight.tales", "nordictrack.diary", "nosework.home", "oakandink", "onecapital.press", "onespot.year",
  "onetable.coast", "onewindow.light", "onlyhammock", "pancakenight", "parkdawn.taichi", "passcam", "petalpress.kids",
  "photon.alley", "pillowfort.engineering", "pixelsunset.club", "playgroundcritic", "pleatcount", "pocketcinema",
  "popprint.kids", "porchweather", "publicpiano.night", "puddlepigment", "quietcorner.sounds", "rigcrew.diary",
  "riley.made.up", "rimelight", "ringworld.sketch", "riverloaf", "saltandsun.days", "saltdough.days", "saltmirror",
  "sample.sketches", "shadecartography", "skyanvil", "slabandmist", "slowclay.studio", "slowrail.window",
  "smallboots.club", "smallfootprint.homes", "sodiumlight.crew", "soggybrass", "sporeprint.notes", "steadylead",
  "steamedwindows", "studio.example", "sunriseheadphones", "tallquiet.sound", "tapetracking", "tazopocket",
  "thebroth.notes", "thinlayers.studio", "tinyflow.yoga", "tinyforecasters", "tinyforest.glass", "tinyhull.sailing",
  "titlecard.club", "tonecaptions", "torchlight.theatre", "typeinthekitchen", "understorey.slow", "voltvan",
  "wallofhands", "wetglass.diaries", "wetpaws.recall", "wheelquickie", "wildlittleones", "wildparent.doc",
  "wildwater.watch", "wokhei.alley", "wordtide",
];

/** Made-up places and the clinics and labs of the health fixtures. A real city needs no entry: the policy allows those. */
export const PLACES: readonly string[] = [
  "City Hospital", "Classic Ave", "Community Hall", "Example Medical", "Example Park", "Grove Street", "Harbour Caf",
  "Hill Park", "Medical Clinic", "Recall St", "Sample Allergy", "Sample Imaging", "Sample Lab", "Sample Labs",
  "Sample Pathology", "Sample St", "Sample Street", "Sampletown", "Sampletown Park",
  // The places module's made-up venues and streets.
  "Corner Cafe", "Example Street", "Lantern Noodle", "Market Lane", "Mill Street", "Night Market", "Park Road", "River Road", "Riverside Bakery",
];

/** Made-up group chats' titles: the crowd's (crowd.ts, as it titles them) and the fixtures'. Matched whatever the case. */
export const GROUP_TITLES: readonly string[] = [
  "book-club", "choir", "climbing", "dinner-crew", "family", "footy", "housemates", "neighbours", "old-team",
  "trip-2025", "uni", "work", "Book club (sample)", "Bulk", "Busy", "Climbers", "Climbing club", "Climbing crew",
  "Club", "club chat", "Crew", "Cy group", "Giveaway", "Group", "Lorem Crew", "Night Owls", "Old flat",
  "Sample walkers", "Sunday climbers", "Trio", "Trivia", "Uni Friends", "Unknown channel, Other Server", "Wedding",
];

/** The n-th made-up name, for a test that needs many: every first name with the first last name, then with the next. */
export function madeUpName(n: number): string {
  const first = FIRST_NAMES[n % FIRST_NAMES.length];
  const last = LAST_NAMES[Math.floor(n / FIRST_NAMES.length) % LAST_NAMES.length];
  return `${first} ${last}`;
}

/** Whether a name is one of these: a first and a last from the lists, or a whole name. */
export function isMadeUpName(name: string): boolean {
  if (WHOLE_NAMES.includes(name)) return true;
  const words = name.split(" ");
  return words.length === 2 && FIRST_NAMES.includes(words[0]!) && LAST_NAMES.includes(words[1]!);
}

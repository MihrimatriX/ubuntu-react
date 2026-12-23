// Characters shown per category, as "char name" pairs separated by "|"; the names are what search matches.
import type { SymbolicIcon } from "../../os/symbolic";
import {
  ArrowRight,
  Characters,
  EmojiActivities,
  EmojiFlags,
  EmojiFood,
  EmojiNature,
  EmojiObjects,
  EmojiPeople,
  EmojiSymbols,
  EmojiTravel,
} from "../../os/symbolic";

type Category = { name: string; icon: SymbolicIcon; chars: [char: string, name: string][] };

const parse = (text: string) =>
  text.split("|").map((entry): [string, string] => {
    const space = entry.indexOf(" ");
    return [entry.slice(0, space), entry.slice(space + 1)];
  });

export const CATEGORIES: Category[] = [
  {
    name: "Smileys & People",
    icon: EmojiPeople,
    chars: parse(
      "😀 Grinning face|😃 Grinning face with big eyes|😄 Grinning face with smiling eyes|😁 Beaming face|😆 Squinting face|😅 Grinning face with sweat|🤣 Rolling on the floor laughing|😂 Face with tears of joy|🙂 Slightly smiling face|🙃 Upside-down face|😉 Winking face|😊 Smiling face with smiling eyes|😇 Smiling face with halo|🥰 Smiling face with hearts|😍 Heart eyes|🤩 Star-struck|😘 Blowing a kiss|😋 Savoring food|😜 Winking with tongue|🤔 Thinking face|🤨 Raised eyebrow|😐 Neutral face|🙄 Rolling eyes|😏 Smirking face|😴 Sleeping face|😷 Medical mask|🤯 Exploding head|🥳 Partying face|😎 Sunglasses|🤓 Nerd face|😢 Crying face|😭 Loudly crying face|😱 Screaming in fear|😡 Pouting face|💀 Skull|👻 Ghost|🤖 Robot|👋 Waving hand|👌 OK hand|✌️ Victory hand|👍 Thumbs up|👎 Thumbs down|👏 Clapping hands|🙏 Folded hands|💪 Flexed biceps|👀 Eyes|🧠 Brain",
    ),
  },
  {
    name: "Animals & Nature",
    icon: EmojiNature,
    chars: parse(
      "🐶 Dog face|🐱 Cat face|🐭 Mouse face|🐰 Rabbit face|🦊 Fox|🐻 Bear|🐼 Panda|🐯 Tiger face|🦁 Lion|🐮 Cow face|🐷 Pig face|🐸 Frog|🐵 Monkey face|🐧 Penguin|🐦 Bird|🦉 Owl|🐺 Wolf|🐴 Horse face|🦄 Unicorn|🐝 Honeybee|🦋 Butterfly|🐢 Turtle|🐙 Octopus|🐬 Dolphin|🐳 Spouting whale|🐘 Elephant|🌵 Cactus|🎄 Christmas tree|🌲 Evergreen tree|🌴 Palm tree|🍀 Four leaf clover|🌹 Rose|🌻 Sunflower|🌞 Sun with face|🌙 Crescent moon|⭐ Star|⚡ High voltage|🔥 Fire|🌈 Rainbow|❄️ Snowflake|💧 Droplet|🌊 Water wave",
    ),
  },
  {
    name: "Food & Drink",
    icon: EmojiFood,
    chars: parse(
      "🍏 Green apple|🍎 Red apple|🍊 Tangerine|🍋 Lemon|🍌 Banana|🍉 Watermelon|🍇 Grapes|🍓 Strawberry|🍒 Cherries|🍑 Peach|🍍 Pineapple|🥝 Kiwi fruit|🍅 Tomato|🥑 Avocado|🌽 Ear of corn|🥕 Carrot|🍞 Bread|🧀 Cheese|🍔 Hamburger|🍟 French fries|🍕 Pizza|🌮 Taco|🍣 Sushi|🍜 Steaming bowl|🍦 Soft ice cream|🍩 Doughnut|🍪 Cookie|🎂 Birthday cake|🍫 Chocolate bar|☕ Hot beverage|🍵 Tea|🍺 Beer mug|🍷 Wine glass",
    ),
  },
  {
    name: "Activities",
    icon: EmojiActivities,
    chars: parse(
      "⚽ Soccer ball|🏀 Basketball|🏈 American football|⚾ Baseball|🎾 Tennis|🏐 Volleyball|🎱 Pool 8 ball|🏓 Ping pong|🥊 Boxing glove|⛳ Flag in hole|🎣 Fishing pole|🎽 Running shirt|🏆 Trophy|🥇 Gold medal|🎮 Video game|🎲 Game die|♟️ Chess pawn|🧩 Puzzle piece|🎨 Artist palette|🎸 Guitar|🎹 Musical keyboard|🎤 Microphone|🎧 Headphone|🎬 Clapper board|🎉 Party popper|🎁 Wrapped gift|🎃 Jack-o-lantern",
    ),
  },
  {
    name: "Travel & Places",
    icon: EmojiTravel,
    chars: parse(
      "🚗 Automobile|🚕 Taxi|🚌 Bus|🚑 Ambulance|🚒 Fire engine|🚜 Tractor|🚲 Bicycle|🏍️ Motorcycle|🚂 Locomotive|🚆 Train|✈️ Airplane|🚀 Rocket|🛸 Flying saucer|🚁 Helicopter|⛵ Sailboat|🚢 Ship|⚓ Anchor|🏠 House|🏢 Office building|🏥 Hospital|🏫 School|🏰 Castle|🗼 Tokyo tower|🗽 Statue of Liberty|⛰️ Mountain|🏖️ Beach|🏕️ Camping|🌍 Globe Europe-Africa|🌎 Globe Americas|🌏 Globe Asia-Australia|🧭 Compass",
    ),
  },
  {
    name: "Objects",
    icon: EmojiObjects,
    chars: parse(
      "⌚ Watch|📱 Mobile phone|💻 Laptop|⌨️ Keyboard|🖥️ Desktop computer|🖨️ Printer|🖱️ Computer mouse|💾 Floppy disk|💿 Optical disk|📷 Camera|🎥 Movie camera|📺 Television|📻 Radio|⏰ Alarm clock|⌛ Hourglass|🔋 Battery|💡 Light bulb|🔦 Flashlight|📚 Books|📎 Paperclip|📌 Pushpin|✂️ Scissors|✏️ Pencil|📝 Memo|📁 File folder|📅 Calendar|📦 Package|✉️ Envelope|🔒 Locked|🔑 Key|🔨 Hammer|🔧 Wrench|⚙️ Gear|🧲 Magnet|🔭 Telescope|💊 Pill|🗑️ Wastebasket",
    ),
  },
  {
    name: "Symbols",
    icon: EmojiSymbols,
    chars: parse(
      "❤️ Red heart|🧡 Orange heart|💛 Yellow heart|💚 Green heart|💙 Blue heart|💜 Purple heart|🖤 Black heart|💔 Broken heart|💯 Hundred points|✅ Check mark button|❌ Cross mark|❓ Question mark|❗ Exclamation mark|⚠️ Warning|🚫 Prohibited|♻️ Recycling symbol|☢️ Radioactive|☮️ Peace symbol|☯️ Yin yang|♈ Aries|🔔 Bell|🎵 Musical note|➕ Plus|➖ Minus|♾️ Infinity|™️ Trade mark|©️ Copyright|®️ Registered",
    ),
  },
  {
    name: "Flags",
    icon: EmojiFlags,
    chars: parse(
      "🏁 Chequered flag|🚩 Triangular flag|🏳️ White flag|🏴 Black flag|🏳️‍🌈 Rainbow flag|🇹🇷 Türkiye|🇬🇧 United Kingdom|🇺🇸 United States|🇩🇪 Germany|🇫🇷 France|🇪🇸 Spain|🇮🇹 Italy|🇳🇱 Netherlands|🇵🇹 Portugal|🇧🇷 Brazil|🇨🇦 Canada|🇯🇵 Japan|🇰🇷 South Korea|🇨🇳 China|🇮🇳 India|🇦🇺 Australia|🇿🇦 South Africa|🇪🇺 European Union|🇺🇳 United Nations",
    ),
  },
  {
    name: "Letters",
    icon: Characters,
    chars: parse(
      "ç c with cedilla|ğ g with breve|ı Dotless i|İ I with dot above|ö o with diaeresis|ş s with cedilla|ü u with diaeresis|ä a with diaeresis|ß Sharp s|ñ n with tilde|é e with acute|è e with grave|ê e with circumflex|å a with ring|æ Ligature ae|ø o with stroke|œ Ligature oe",
    ),
  },
  {
    name: "Punctuation",
    icon: Characters,
    chars: parse(
      "– En dash|— Em dash|… Ellipsis|• Bullet|· Middle dot|« Left guillemet|» Right guillemet|“ Left double quote|” Right double quote|‘ Left single quote|’ Right single quote|¿ Inverted question mark|¡ Inverted exclamation mark|§ Section sign|¶ Pilcrow|† Dagger|‡ Double dagger|° Degree sign",
    ),
  },
  {
    name: "Currencies",
    icon: EmojiSymbols,
    chars: parse("₺ Turkish lira sign|€ Euro sign|£ Pound sign|¥ Yen sign|₿ Bitcoin sign|¢ Cent sign"),
  },
  {
    name: "Math",
    icon: EmojiSymbols,
    chars: parse(
      "± Plus-minus|× Multiplication|÷ Division|≈ Almost equal|≠ Not equal|≤ Less or equal|≥ Greater or equal|∞ Infinity|√ Square root|∑ Summation|∏ Product|∫ Integral|∂ Partial differential|∆ Increment|π Pi|µ Micro sign|Ω Omega|α Alpha|β Beta|λ Lambda|∈ Element of|∉ Not an element of|∅ Empty set|∩ Intersection|∪ Union|¬ Not|∧ And|∨ Or|∀ For all|∃ There exists|½ One half|¼ One quarter|¾ Three quarters|² Superscript two|³ Superscript three|‰ Per mille",
    ),
  },
  {
    name: "Arrows",
    icon: ArrowRight,
    chars: parse(
      "← Leftwards arrow|→ Rightwards arrow|↑ Upwards arrow|↓ Downwards arrow|↔ Left right arrow|⇐ Leftwards double arrow|⇒ Rightwards double arrow|⇔ Left right double arrow|↩ Return arrow",
    ),
  },
];

export const QUICK_REACTIONS = ["👏", "👍", "❤️", "😂", "😮", "🎉"];

const EMOJI = [
  ..."👏👍👎🙏💪👋🤝👌",
  "❤️",
  ..."🔥🎉💯🚀⭐😀😂🤣😊😍🥳😎🤔😮😅😢😭😡😴🤯🙌👀",
  "✅",
  "❌",
  ..."❓❗⏰☕🍕💡📌🎯🏆🌹",
];

export function EmojiGrid({ onPick }: { onPick(emoji: string): void }) {
  return (
    <div className="grid grid-cols-8 gap-0.5 p-1">
      {EMOJI.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={emoji}
          onClick={() => onPick(emoji)}
          className="grid size-8 place-items-center rounded-lg text-lg hover:bg-white/10"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

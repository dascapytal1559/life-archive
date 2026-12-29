// How a habit done is said, as a moment of the owner's day (the module's rows in the calendar, server/calendar.ts; the
// Rituals table, server/habitsTab.ts; the agents' door's calendar_day, calendarKind.ts) and on its tabs' rows of dots
// (viewer/dots.ts): the habits are each person's own list, kept in rituals' store with their names (src/habits.ts), so
// the module keeps no words for any of them. A habit or a required check the caller has no name for is said by its id
// in words ("cold_shower" is "Cold shower", "morning-priority-review" is "Morning priority review"); a time held is
// "Wall sit 1:15" (heldText). Both halves read it, so it imports nothing.

/** A habit done, or a required check, said by its id in words. */
export function habitDoing(habit: string): string {
  const words = habit.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "1:15" for 75 seconds: how long a habit measured in seconds was held, in minutes and seconds, as rituals writes it. */
export function heldText(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

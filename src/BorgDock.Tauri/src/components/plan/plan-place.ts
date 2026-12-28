/** What a view of a plan can be told: scroll by so many pixels. */
export interface PlanScroller {
  scrollBy: (y: number) => void;
}

/**
 * How far each plan was read this session, by plan and format: going to
 * Comments and back to the plan returns to the same place.
 */
const places = new Map<string, number>();

export function placeIn(plan: string): number {
  return places.get(plan) ?? 0;
}

export function keepPlace(plan: string, y: number): void {
  places.set(plan, y);
}

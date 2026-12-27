// Galactic War fork (GPL-3.0-or-later): a ship's failed route search, remembered while its route is being found.
//
// When the route search finds no way, the pathfinder looks for a detour (pathcore.js find): a rough way round, whose
// first leg is searched for in turn. Where nothing stands between the ship and its goal but moving ships, that leg is
// the whole way: the same search, from the same place to the same goal, failing again. In a battle of 150 population a
// side that was a third of all the time spent on routes, and the longest steps of all. Nothing moves while one route
// is being found, so the same question has the same answer; it is forgotten as soon as the route is done.

export class FailedSearch {
  constructor() {
    this.open = false;
    this.unit = null;
    this.states = 0;
    this.x = this.y = this.heading = this.speed = this.goalX = this.goalY = this.loose = this.budget = 0;
    this.face = undefined;
  }

  /** A route is about to be looked for. A search on a clock can fail for want of time, so those are not kept. */
  begin(searchMs) {
    this.unit = null;
    this.open = searchMs === Infinity;
  }

  end() {
    this.unit = null;
    this.open = false;
  }

  keep(unit, goalX, goalY, loose, face, budget, states) {
    if (!this.open) return;
    this.unit = unit;
    this.x = unit.x;
    this.y = unit.y;
    this.heading = unit.heading;
    this.speed = unit.speed;
    this.goalX = goalX;
    this.goalY = goalY;
    this.loose = loose;
    this.face = face;
    this.budget = budget;
    this.states = states;
  }

  /** Whether this is the search that failed last: the same ship, pose, goal, facing and number of states to spend. */
  is(unit, goalX, goalY, loose, face, budget) {
    return (
      this.unit === unit &&
      this.x === unit.x &&
      this.y === unit.y &&
      this.heading === unit.heading &&
      this.speed === unit.speed &&
      this.goalX === goalX &&
      this.goalY === goalY &&
      this.loose === loose &&
      this.face === face &&
      this.budget === budget
    );
  }
}

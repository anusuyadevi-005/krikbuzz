/**
 * Realistic T20 rosters for the simulated always-live match (`demo`).
 * Each squad has 11 players with at least 6 bowlers so the 4-over-per-bowler
 * T20 limit (6 * 4 = 24 overs available) can always cover a full 20-over innings.
 */
export const DEMO_TEAMS = Object.freeze({
  teamA: Object.freeze({
    name: 'India',
    shortName: 'IND',
    code: 'IN',
    players: Object.freeze([
      { name: 'Rohit Sharma', role: 'Batter', canBowl: false },
      { name: 'Yashasvi Jaiswal', role: 'Batter', canBowl: false },
      { name: 'Virat Kohli', role: 'Batter', canBowl: false },
      { name: 'Suryakumar Yadav', role: 'Batter', canBowl: false },
      { name: 'Rishabh Pant', role: 'Wicketkeeper', canBowl: false },
      { name: 'Hardik Pandya', role: 'All-rounder', canBowl: true },
      { name: 'Ravindra Jadeja', role: 'All-rounder', canBowl: true },
      { name: 'Axar Patel', role: 'All-rounder', canBowl: true },
      { name: 'Kuldeep Yadav', role: 'Bowler', canBowl: true },
      { name: 'Jasprit Bumrah', role: 'Bowler', canBowl: true },
      { name: 'Arshdeep Singh', role: 'Bowler', canBowl: true },
    ]),
  }),
  teamB: Object.freeze({
    name: 'Australia',
    shortName: 'AUS',
    code: 'AU',
    players: Object.freeze([
      { name: 'Travis Head', role: 'Batter', canBowl: false },
      { name: 'Mitchell Marsh', role: 'All-rounder', canBowl: true },
      { name: 'David Warner', role: 'Batter', canBowl: false },
      { name: 'Glenn Maxwell', role: 'All-rounder', canBowl: true },
      { name: 'Marcus Stoinis', role: 'All-rounder', canBowl: true },
      { name: 'Tim David', role: 'Batter', canBowl: false },
      { name: 'Josh Inglis', role: 'Wicketkeeper', canBowl: false },
      { name: 'Pat Cummins', role: 'Bowler', canBowl: true },
      { name: 'Mitchell Starc', role: 'Bowler', canBowl: true },
      { name: 'Adam Zampa', role: 'Bowler', canBowl: true },
      { name: 'Josh Hazlewood', role: 'Bowler', canBowl: true },
    ]),
  }),
});

export function cloneDemoTeams() {
  return {
    teamA: {
      ...DEMO_TEAMS.teamA,
      players: DEMO_TEAMS.teamA.players.map((p) => ({ ...p })),
    },
    teamB: {
      ...DEMO_TEAMS.teamB,
      players: DEMO_TEAMS.teamB.players.map((p) => ({ ...p })),
    },
  };
}

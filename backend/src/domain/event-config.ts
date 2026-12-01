export type GameId = 'lol' | 'val' | 'tft' | 'rb6' | 'cs2' | 'cod' | 'ow';
export type EventType = 'lp' | 'league';
export type EventSource = string;
export type GameMode = string;

export interface EventConfig {
  game: GameId;
  eventType: EventType;
  source: EventSource;
  gameMode: GameMode;
}

import type { EventConfig, GameId } from './event-config';

export interface GameDefinition {
  id: GameId;
  name: string;
  enabled: boolean;
  modes: readonly string[];
}

export const GAME_REGISTRY: Record<GameId, GameDefinition> = {
  lol: {
    id: 'lol',
    name: 'League of Legends',
    enabled: true,
    modes: ['ranked_solo', 'ranked_flex'],
  },
  val: {
    id: 'val',
    name: 'VALORANT',
    enabled: false,
    modes: ['competitive'],
  },
  tft: {
    id: 'tft',
    name: 'Teamfight Tactics',
    enabled: false,
    modes: ['ranked'],
  },
  ow: {
    id: 'ow',
    name: 'Overwatch',
    enabled: false,
    modes: ['competitive_role', 'competitive_open'],
  },
  cs2: {
    id: 'cs2',
    name: 'Counter-Strike 2',
    enabled: false,
    modes: ['premier', 'faceit_5v5'],
  },
  rb6: {
    id: 'rb6',
    name: 'Rainbow Six Siege',
    enabled: false,
    modes: ['ranked'],
  },
  cod: {
    id: 'cod',
    name: 'Call of Duty',
    enabled: false,
    modes: ['ranked', 'warzone'],
  },
};
export const DEFAULT_EVENT_CONFIG: EventConfig = {
  game: 'lol',
  eventType: 'lp',
  source: 'auto',
  gameMode: 'ranked_solo',
};

export function isSupportedEventConfig(config: EventConfig): boolean {
  const game = GAME_REGISTRY[config.game];

  if (!game || !game.enabled) {
    return false;
  }

  if (!game.modes.includes(config.gameMode)) {
    return false;
  }

  // Until the League scoring engine and Flex tracking exist,
  // only the existing LoL Solo/Duo configuration is supported.
  return (
    config.game === 'lol' &&
    (config.eventType === 'lp' || config.eventType === 'league') &&
    config.source === 'auto' &&
    config.gameMode === 'ranked_solo'
  );
}

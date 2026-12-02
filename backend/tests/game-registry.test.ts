import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVENT_CONFIG,
  GAME_REGISTRY,
  isSupportedEventConfig,
} from '../src/domain/game-registry';

describe('Game Registry', () => {
  it('contains our planned games', () => {
    expect(Object.keys(GAME_REGISTRY)).toHaveLength(7);
    expect(GAME_REGISTRY.ow.name).toBe('Overwatch');
    expect(GAME_REGISTRY.cs2.enabled).toBe(false);
  });
  it('accepts the existing LoL configuration', () => {
    expect(isSupportedEventConfig(DEFAULT_EVENT_CONFIG)).toBe(true);
  });
  it('supports League events for LoL Solo/Duo', () => {
    expect(
      isSupportedEventConfig({
        ...DEFAULT_EVENT_CONFIG,
        eventType: 'league',
      }),
    ).toBe(true);
  });
  it('rejects unfinished game modes', () => {
    expect(
      isSupportedEventConfig({
        ...DEFAULT_EVENT_CONFIG,
        gameMode: 'ranked_flex',
      }),
    ).toBe(false);
  });
  it('rejects games without an implemented provider', () => {
    expect(
      isSupportedEventConfig({
        ...DEFAULT_EVENT_CONFIG,
        game: 'ow',
        gameMode: 'competitive_role',
      }),
    ).toBe(false);
  });
});

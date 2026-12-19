import { buildCorsOptions } from './cors.js';

describe('buildCorsOptions', () => {
  it('returns null when WEB_ORIGIN is missing or blank', () => {
    expect(buildCorsOptions(undefined)).toBeNull();
    expect(buildCorsOptions('')).toBeNull();
    expect(buildCorsOptions('   ')).toBeNull();
  });

  it('restricts the origin to the configured value and allows credentials (spec 016)', () => {
    const options = buildCorsOptions('http://localhost:5173/');

    expect(options?.origin).toEqual(['http://localhost:5173']);
    expect(options?.credentials).toBe(true);
    expect(options?.methods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'PATCH', 'DELETE']),
    );
  });
});

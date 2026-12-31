export const MOCK_SCENARIOS = [
  'exito',
  'error-500',
  'error-503',
  'timeout',
  'error-negocio',
] as const;

export type MockScenario = (typeof MOCK_SCENARIOS)[number];

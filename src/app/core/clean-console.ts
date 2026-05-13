const benignConsoleFragments = [
  'Angular is running in development mode',
  'Canvas2D: Multiple readback operations using getImageData',
  '<svg> attribute width: Unexpected end of attribute',
  '<svg> attribute height: Unexpected end of attribute',
  'Pattern attribute value ^[a-zA-Z. 0-9',
  'Invalid regular expression: /^[a-zA-Z. 0-9',
  'Tracking Prevention blocked access to storage for https://lh3.googleusercontent.com/',
];

type ConsoleMethod = 'debug' | 'log' | 'info' | 'warn' | 'error';

function stringifyConsoleArg(value: unknown): string {
  if (value instanceof Error) {
    return `${value.name}: ${value.message}\n${value.stack || ''}`;
  }
  if (typeof value === 'string') return value;
  if (value == null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function isKnownBenignConsoleMessage(value: unknown): boolean {
  const values = Array.isArray(value) ? value : [value];
  const message = values.map(stringifyConsoleArg).join(' ');
  return benignConsoleFragments.some(fragment => message.includes(fragment));
}

export function installCleanConsole(): void {
  if (typeof window === 'undefined') return;

  const marker = '__connectHubCleanConsoleInstalled';
  const target = window as unknown as Record<string, unknown>;
  if (target[marker]) return;
  target[marker] = true;

  const methods: ConsoleMethod[] = ['debug', 'log', 'info', 'warn', 'error'];
  for (const method of methods) {
    const original = console[method]?.bind(console);
    if (!original) continue;

    console[method] = (...args: unknown[]) => {
      if (isKnownBenignConsoleMessage(args)) return;
      if (method === 'debug') return;
      original(...args);
    };
  }

  window.addEventListener('unhandledrejection', event => {
    if (isKnownBenignConsoleMessage(event.reason)) {
      event.preventDefault();
    }
  });

  window.addEventListener('error', event => {
    if (isKnownBenignConsoleMessage(event.error) || isKnownBenignConsoleMessage(event.message)) {
      event.preventDefault();
    }
  }, true);
}

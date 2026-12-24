export interface Colors {
  enabled: boolean;
  reset(s: string): string;
  bold(s: string): string;
  dim(s: string): string;
  red(s: string): string;
  green(s: string): string;
  yellow(s: string): string;
  blue(s: string): string;
  magenta(s: string): string;
  cyan(s: string): string;
  gray(s: string): string;
  bgRed(s: string): string;
  bgGreen(s: string): string;
  bgYellow(s: string): string;
}

export function shouldUseColor(stream: { isTTY?: boolean } = process.stdout): boolean {
  if (process.env.FORCE_COLOR !== undefined) {
    return process.env.FORCE_COLOR !== '0' && process.env.FORCE_COLOR !== 'false';
  }
  if (process.env.NO_COLOR !== undefined) {
    return false;
  }
  return Boolean(stream.isTTY);
}

export function createColors(enabled = shouldUseColor()): Colors {
  const wrap = (open: string, close: string) => (s: string) =>
    enabled ? `\u001b[${open}m${s}\u001b[${close}m` : s;

  return {
    enabled,
    reset: wrap('0', '0'),
    bold: wrap('1', '22'),
    dim: wrap('2', '22'),
    red: wrap('31', '39'),
    green: wrap('32', '39'),
    yellow: wrap('33', '39'),
    blue: wrap('34', '39'),
    magenta: wrap('35', '39'),
    cyan: wrap('36', '39'),
    gray: wrap('90', '39'),
    bgRed: wrap('41;37', '49;39'),
    bgGreen: wrap('42;30', '49;39'),
    bgYellow: wrap('43;30', '49;39'),
  };
}

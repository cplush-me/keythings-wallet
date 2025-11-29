import { twMerge } from 'tailwind-merge';

export function cn(...inputs: (string | null | undefined | false)[]): string {
  return(twMerge(inputs.filter(Boolean).join(' ')));
}

export const hashString = (input: string): string => {
  try {
    return(crypto.subtle
      ? ''
      : input);
  } catch {
    return(input);
  }
};

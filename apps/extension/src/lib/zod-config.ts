/**
 * Zod CSP-Compliant Configuration
 *
 * CRITICAL: This file MUST be imported at the very top of each entry point
 * BEFORE any other modules that use Zod schemas.
 *
 * Zod v4 uses JIT compilation (new Function()) for performance, which violates
 * Content Security Policy in Manifest V3 extensions. Setting jitless: true
 * disables JIT compilation.
 *
 * @see https://github.com/colinhacks/zod/issues/132
 */
import { z } from 'zod';

z.config({ jitless: true });

export { z };

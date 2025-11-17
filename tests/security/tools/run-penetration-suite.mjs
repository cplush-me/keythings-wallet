#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const projectRoot = path.resolve(__dirname, '..', '..', '..');

export const defaultConfig = {
  retire: {
    enabled: true,
    path: projectRoot,
    severity: 'medium',
    outputFormat: 'json',
    additionalArgs: []
  },
  zap: {
    enabled: true,
    mode: 'baseline',
    target: 'http://localhost:4173',
    contextFile: null,
    reportDirectory: 'security/reports',
    htmlReportName: 'zap-baseline-report.html',
    jsonReportName: 'zap-baseline-report.json',
    failOnRisk: 'medium',
    scanTimeoutMinutes: 10,
    extraDockerArgs: [],
    env: {},
    additionalZapArgs: []
  },
  browser: {
    enabled: false,
    command: null,
    args: [],
    scenarios: [],
    headless: true,
    persistSession: true,
    sessionFile: 'security/.sessions/browser.json',
    artifactsDir: 'security/reports/browser-artifacts',
    storageState: null,
    timeoutSeconds: 900,
    env: {},
    cwd: null,
    shell: false
  },
  proxy: {
    enabled: false,
    command: null,
    args: [],
    scope: [],
    filters: [],
    captureFile: 'security/reports/proxy-capture.har',
    replayFile: null,
    timeoutSeconds: 900,
    env: {},
    cwd: null,
    shell: false
  },
  python: {
    enabled: false,
    command: 'python',
    script: null,
    args: [],
    timeoutSeconds: 600,
    env: {},
    cwd: null,
    shell: false
  },
  terminal: {
    enabled: false,
    command: 'bash',
    script: null,
    args: [],
    commands: [],
    timeoutSeconds: 600,
    env: {},
    cwd: null,
    shell: false
  },
  reporting: {
    summaryFile: 'security/reports/pentest-suite-summary.json',
    append: false
  }
};

export const severityOrder = ['informational', 'low', 'medium', 'high'];

const defaultLogger = {
  info: (message) => console.log(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message)
};

async function fileExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return false;
    }
    throw error;
  }
}

export function sanitizeText(input) {
  if (!input) {
    return '';
  }

  return String(input)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/0x[a-fA-F0-9]{16,}/g, '[REDACTED_HEX]')
    .replace(/[A-Za-z0-9+/=]{24,}/g, '[REDACTED_TOKEN]')
    .replace(/\b\d{8,}\b/g, '[REDACTED_NUMERIC]');
}

function resolveProjectPath(maybePath) {
  if (!maybePath) {
    return null;
  }
  return path.isAbsolute(maybePath) ? maybePath : path.resolve(projectRoot, maybePath);
}

function mergeSection(defaultSection, overrideSection) {
  if (!overrideSection) {
    return { ...defaultSection };
  }
  return { ...defaultSection, ...overrideSection };
}

function trimOutput(value, limit = 2000) {
  if (!value) {
    return '';
  }
  const stringValue = String(value);
  if (stringValue.length <= limit) {
    return stringValue;
  }
  return `${stringValue.slice(0, limit)}…`;
}

export function buildToolSummary(tool, label, result = {}) {
  const summary = {
    tool,
    label,
    stdout: trimOutput(sanitizeText(result.stdout ?? '')),
    stderr: trimOutput(sanitizeText(result.stderr ?? '')),
    exitCode: typeof result.exitCode === 'number' ? result.exitCode : 0
  };

  const artifactPaths = {};
  if (result.reportPath) {
    artifactPaths.jsonReport = path.relative(projectRoot, result.reportPath);
  }
  if (result.htmlReportPath) {
    artifactPaths.htmlReport = path.relative(projectRoot, result.htmlReportPath);
  }
  if (result.artifactsPath) {
    artifactPaths.artifacts = path.relative(projectRoot, result.artifactsPath);
  }
  if (result.sessionFile) {
    artifactPaths.session = path.relative(projectRoot, result.sessionFile);
  }

  if (Object.keys(artifactPaths).length > 0) {
    summary.artifacts = artifactPaths;
  }

  return summary;
}

export async function loadConfig(explicitPath) {
  const searchPaths = [];
  if (explicitPath) {
    const resolved = path.isAbsolute(explicitPath)
      ? explicitPath
      : path.resolve(projectRoot, explicitPath);
    searchPaths.push(resolved);
  }

  const canonicalConfig = path.resolve(projectRoot, 'tests', 'security', 'config', 'security.config.json');
  if (!searchPaths.includes(canonicalConfig)) {
    searchPaths.push(canonicalConfig);
  }

  const legacyConfig = path.resolve(projectRoot, 'security.config.json');
  if (!searchPaths.includes(legacyConfig)) {
    searchPaths.push(legacyConfig);
  }

  for (const candidate of searchPaths) {
    if (await fileExists(candidate)) {
      const raw = await readFile(candidate, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        retire: mergeSection(defaultConfig.retire, parsed.retire),
        zap: mergeSection(defaultConfig.zap, parsed.zap),
        browser: mergeSection(defaultConfig.browser, parsed.browser),
        proxy: mergeSection(defaultConfig.proxy, parsed.proxy),
        python: mergeSection(defaultConfig.python, parsed.python),
        terminal: mergeSection(defaultConfig.terminal, parsed.terminal),
        reporting: mergeSection(defaultConfig.reporting, parsed.reporting)
      };
    }
  }

  return defaultConfig;
}

function buildRunnerOptions(config) {
  const cwd = resolveProjectPath(config?.cwd) ?? projectRoot;
  const timeout = config?.timeoutSeconds ?? undefined;
  const shell = config?.shell ?? false;
  const env = {
    ...process.env,
    ...(config?.env ?? {})
  };

  return { cwd, env, timeout, shell };
}

export async function prepareBrowserExecution(config) {
  if (!config?.command) {
    throw new Error('Browser automation tool is enabled but no command was provided.');
  }

  const args = [...(config.args ?? [])];

  if (config.scenarios?.length) {
    args.push('--scenarios', config.scenarios.join(','));
  }

  if (config.headless === false) {
    args.push('--headed');
  }

  if (config.persistSession && config.sessionFile) {
    const sessionPath = resolveProjectPath(config.sessionFile);
    if (sessionPath) {
      await mkdir(path.dirname(sessionPath), { recursive: true });
      args.push('--session', sessionPath);
    }
  }

  if (config.storageState) {
    const storageStatePath = resolveProjectPath(config.storageState);
    if (storageStatePath) {
      args.push('--storage-state', storageStatePath);
    }
  }

  if (config.artifactsDir) {
    const artifactsPath = resolveProjectPath(config.artifactsDir);
    if (artifactsPath) {
      await mkdir(artifactsPath, { recursive: true });
      args.push('--artifacts', artifactsPath);
    }
  }

  return {
    command: config.command,
    args,
    options: buildRunnerOptions(config)
  };
}

export async function runBrowserAudits(config, commandRunner) {
  const execution = await prepareBrowserExecution(config);
  return commandRunner(execution.command, execution.args, execution.options);
}

export async function prepareProxyExecution(config) {
  if (!config?.command) {
    throw new Error('Proxy interception tool is enabled but no command was provided.');
  }

  const args = [...(config.args ?? [])];

  if (config.scope?.length) {
    args.push('--scope', config.scope.join(','));
  }

  if (config.filters?.length) {
    for (const filter of config.filters) {
      args.push('--filter', filter);
    }
  }

  if (config.captureFile) {
    const capturePath = resolveProjectPath(config.captureFile);
    if (capturePath) {
      await mkdir(path.dirname(capturePath), { recursive: true });
      args.push('--capture', capturePath);
    }
  }

  if (config.replayFile) {
    const replayPath = resolveProjectPath(config.replayFile);
    if (replayPath) {
      args.push('--replay', replayPath);
    }
  }

  return {
    command: config.command,
    args,
    options: buildRunnerOptions(config)
  };
}

export async function runProxyAnalysis(config, commandRunner) {
  const execution = await prepareProxyExecution(config);
  return commandRunner(execution.command, execution.args, execution.options);
}

export function preparePythonExecution(config) {
  const command = config?.command ?? defaultConfig.python.command;
  const script = config?.script;

  if (!script) {
    throw new Error('Python runtime was enabled without specifying a script to execute.');
  }

  const args = [];
  const resolvedScript = resolveProjectPath(script);
  if (!resolvedScript) {
    throw new Error('Unable to resolve python script path.');
  }
  args.push(resolvedScript);
  if (config?.args?.length) {
    args.push(...config.args);
  }

  return {
    command,
    args,
    options: buildRunnerOptions(config)
  };
}

export function runPythonRuntime(config, commandRunner) {
  const execution = preparePythonExecution(config);
  return commandRunner(execution.command, execution.args, execution.options);
}

export function prepareTerminalExecution(config) {
  const command = config?.command ?? defaultConfig.terminal.command;
  const args = [...(config?.args ?? [])];

  if (config?.script) {
    const scriptPath = resolveProjectPath(config.script);
    if (!scriptPath) {
      throw new Error('Unable to resolve terminal script path.');
    }
    args.push(scriptPath);
  }

  if (config?.commands?.length) {
    args.push('--');
    args.push(...config.commands);
  }

  return {
    command,
    args,
    options: buildRunnerOptions(config)
  };
}

export function runTerminalAutomation(config, commandRunner) {
  const execution = prepareTerminalExecution(config);
  return commandRunner(execution.command, execution.args, execution.options);
}

export function runCommand(command, args, { cwd = projectRoot, env = process.env, timeout, shell } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: shell ?? false,
      timeout: timeout ? timeout * 1000 : undefined
    });

    let stdout = '';
    let stderr = '';

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
    }

    child.on('error', (error) => {
      error.stdout = stdout;
      error.stderr = stderr;
      reject(error);
    });

    child.on('close', (code, signal) => {
      if (signal) {
        const err = new Error(`Command ${command} terminated with signal ${signal}`);
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else if (code !== 0) {
        const err = new Error(`Command ${command} exited with code ${code}`);
        err.stdout = stdout;
        err.stderr = stderr;
        err.code = code;
        reject(err);
      } else {
        resolve({ stdout, stderr, exitCode: 0 });
      }
    });
  });
}

export async function ensureCommandAvailable(command, commandRunner = runCommand) {
  try {
    if (process.platform === 'win32') {
      await commandRunner('where', [command], { shell: true });
    } else {
      await commandRunner('which', [command]);
    }
  } catch (error) {
    throw new Error(`Required command \`${command}\` is not available in PATH. Install it before running the security suite.`);
  }
}

export async function runRetire(retireConfig, commandRunner = runCommand) {
  let retireBin;
  if (process.platform === 'win32') {
    const exePath = path.resolve(projectRoot, 'node_modules', '.bin', 'retire.exe');
    const cmdPath = path.resolve(projectRoot, 'node_modules', '.bin', 'retire.cmd');

    if (await fileExists(exePath)) {
      retireBin = exePath;
    } else if (await fileExists(cmdPath)) {
      retireBin = cmdPath;
    } else {
      throw new Error('retire.js binary not found. Please run "bun install" first.');
    }
  } else {
    retireBin = path.resolve(projectRoot, 'node_modules', '.bin', 'retire');
  }

  const args = [];
  if (retireConfig.outputFormat) {
    args.push('--outputformat', retireConfig.outputFormat);
  }
  if (retireConfig.severity) {
    args.push('--severity', retireConfig.severity);
  }
  if (retireConfig.additionalArgs?.length) {
    args.push(...retireConfig.additionalArgs);
  }
  if (retireConfig.path) {
    args.push(retireConfig.path);
  }

  return commandRunner(retireBin, args);
}

export async function runZap(zapConfig, commandRunner = runCommand) {
  await ensureCommandAvailable('docker', commandRunner);

  const reportsDir = path.isAbsolute(zapConfig.reportDirectory)
    ? zapConfig.reportDirectory
    : path.resolve(projectRoot, zapConfig.reportDirectory);
  await mkdir(reportsDir, { recursive: true });

  const htmlReportName = zapConfig.htmlReportName || 'zap-baseline-report.html';
  const jsonReportName = zapConfig.jsonReportName || 'zap-baseline-report.json';

  const scriptName = zapConfig.mode === 'full' ? 'zap-full-scan.py' : 'zap-baseline.py';

  const dockerArgs = ['run', '--rm'];

  if (zapConfig.extraDockerArgs?.length) {
    dockerArgs.push(...zapConfig.extraDockerArgs);
  }

  dockerArgs.push('-v', `${reportsDir}:/zap/wrk`);

  Object.entries(zapConfig.env ?? {}).forEach(([key, value]) => {
    dockerArgs.push('-e', `${key}=${value}`);
  });

  const dockerImage = zapConfig.dockerImage || 'owasp/zap2docker-stable';
  dockerArgs.push(dockerImage, scriptName, '-t', zapConfig.target);

  if (zapConfig.contextFile) {
    dockerArgs.push('-c', zapConfig.contextFile);
  }

  dockerArgs.push('-r', htmlReportName, '-J', jsonReportName);

  if (zapConfig.scanTimeoutMinutes) {
    dockerArgs.push('-m', String(zapConfig.scanTimeoutMinutes));
  }

  if (zapConfig.additionalZapArgs?.length) {
    dockerArgs.push('-z', zapConfig.additionalZapArgs.join(' '));
  }

  const executionResult = await commandRunner('docker', dockerArgs, {
    timeout: zapConfig.scanTimeoutMinutes ? zapConfig.scanTimeoutMinutes * 60 + 300 : undefined
  });

  const jsonReportPath = path.join(reportsDir, jsonReportName);
  if (!(await fileExists(jsonReportPath))) {
    throw new Error(`Expected ZAP JSON report not found at ${jsonReportPath}`);
  }

  const report = JSON.parse(await readFile(jsonReportPath, 'utf8'));
  enforceZapThreshold(report, zapConfig.failOnRisk ?? 'medium');

  return {
    ...executionResult,
    reportPath: jsonReportPath,
    htmlReportPath: path.join(reportsDir, htmlReportName)
  };
}

export function severityIndex(severity) {
  const idx = severityOrder.indexOf(severity.toLowerCase());
  if (idx === -1) {
    throw new Error(`Unknown severity level: ${severity}`);
  }
  return idx;
}

export function mapRiskCode(code) {
  switch (String(code)) {
    case '3':
      return 'high';
    case '2':
      return 'medium';
    case '1':
      return 'low';
    default:
      return 'informational';
  }
}

export function collectZapAlerts(report) {
  if (!report || typeof report !== 'object') {
    return [];
  }
  const sites = Array.isArray(report.site) ? report.site : [];
  const alerts = [];
  for (const site of sites) {
    const siteAlerts = Array.isArray(site.alerts) ? site.alerts : [];
    for (const alert of siteAlerts) {
      alerts.push(alert);
    }
  }
  return alerts;
}

export function enforceZapThreshold(report, thresholdSeverity) {
  if (!thresholdSeverity) {
    return;
  }
  if (thresholdSeverity.toLowerCase() === 'off') {
    return;
  }
  const thresholdIndex = severityIndex(thresholdSeverity);
  const alerts = collectZapAlerts(report);
  const failingAlerts = alerts.filter((alert) => {
    const risk = mapRiskCode(alert.riskcode ?? alert.riskCode ?? alert.risk);
    return severityIndex(risk) >= thresholdIndex;
  });

  if (failingAlerts.length > 0) {
    const summary = failingAlerts
      .map((alert) => `${alert.alert ?? 'Unknown issue'} (risk: ${mapRiskCode(alert.riskcode ?? alert.riskCode ?? alert.risk)})`)
      .join('\n - ');
    throw new Error(`OWASP ZAP reported ${failingAlerts.length} alerts at or above ${thresholdSeverity} severity:\n - ${summary}`);
  }
}

export async function main({ config, logger = defaultLogger, commandRunner = runCommand } = {}) {
  const configuration = config ?? (await loadConfig(process.env.PENTEST_CONFIG));
  const results = [];
  const summaries = [];

  const registerResult = (key, label, outcome = {}) => {
    results.push(key);
    summaries.push(buildToolSummary(key, label, outcome));
  };

  if (configuration.retire?.enabled) {
    logger.info('Running dependency vulnerability scan.');
    const outcome = await runRetire(configuration.retire, commandRunner);
    registerResult('retire', 'Dependency vulnerability scan (retire.js)', outcome);
  } else {
    logger.info('Dependency vulnerability scan disabled by configuration.');
  }

  if (configuration.zap?.enabled) {
    logger.info(
      configuration.zap.mode === 'full'
        ? 'Running OWASP ZAP full scan against configured target.'
        : 'Running OWASP ZAP baseline scan against configured target.'
    );
    const outcome = await runZap(configuration.zap, commandRunner);
    registerResult(
      `zap-${configuration.zap.mode}`,
      configuration.zap.mode === 'full'
        ? 'OWASP ZAP full scan'
        : 'OWASP ZAP baseline scan',
      outcome
    );
  } else {
    logger.info('OWASP ZAP scan disabled by configuration.');
  }

  if (configuration.browser?.enabled) {
    logger.info('Executing Strix-inspired browser automation probes.');
    const outcome = await runBrowserAudits(configuration.browser, commandRunner);
    registerResult('browser', 'Browser automation reconnaissance', {
      ...outcome,
      artifactsPath: configuration.browser.artifactsDir
        ? resolveProjectPath(configuration.browser.artifactsDir)
        : undefined,
      sessionFile: configuration.browser.sessionFile
        ? resolveProjectPath(configuration.browser.sessionFile)
        : undefined
    });
  } else {
    logger.info('Browser automation probes disabled by configuration.');
  }

  if (configuration.proxy?.enabled) {
    logger.info('Running proxy interception analytics.');
    const outcome = await runProxyAnalysis(configuration.proxy, commandRunner);
    registerResult('proxy', 'HTTP proxy interception analysis', {
      ...outcome,
      artifactsPath: configuration.proxy.captureFile
        ? resolveProjectPath(configuration.proxy.captureFile)
        : undefined
    });
  } else {
    logger.info('Proxy interception analytics disabled by configuration.');
  }

  if (configuration.python?.enabled) {
    logger.info('Launching Python exploit harness.');
    const outcome = await runPythonRuntime(configuration.python, commandRunner);
    registerResult('python', 'Python exploit harness', outcome);
  } else {
    logger.info('Python exploit harness disabled by configuration.');
  }

  if (configuration.terminal?.enabled) {
    logger.info('Executing terminal automation playbooks.');
    const outcome = await runTerminalAutomation(configuration.terminal, commandRunner);
    registerResult('terminal', 'Terminal automation playbook', outcome);
  } else {
    logger.info('Terminal automation playbooks disabled by configuration.');
  }

  if (results.length === 0) {
    logger.warn('No security scans were executed. Enable at least one tool in the security configuration.');
  }

  if (summaries.length > 0 && configuration.reporting?.summaryFile) {
    const summaryPath = resolveProjectPath(configuration.reporting.summaryFile);
    const summaryDir = path.dirname(summaryPath);
    await mkdir(summaryDir, { recursive: true });
    const runEntry = {
      generatedAt: new Date().toISOString(),
      tools: summaries
    };

    if (configuration.reporting.append) {
      let payload = { runs: [] };
      if (await fileExists(summaryPath)) {
        try {
          const existingRaw = await readFile(summaryPath, 'utf8');
          const existing = JSON.parse(existingRaw);
          if (Array.isArray(existing?.runs)) {
            payload = existing;
          } else if (Array.isArray(existing)) {
            payload = { runs: existing };
          } else if (existing) {
            payload = { runs: [existing] };
          }
        } catch (error) {
          logger.warn('Unable to parse existing summary file, creating a new one.');
        }
      }
      payload.runs = [...(payload.runs ?? []), runEntry];
      await writeFile(summaryPath, `${JSON.stringify(payload, null, 2)}\n`);
    } else {
      await writeFile(summaryPath, `${JSON.stringify(runEntry, null, 2)}\n`);
    }

    logger.info(
      `Security suite summary saved to ${path.relative(projectRoot, summaryPath)}`
    );
  }

  return results;
}

async function handleSuiteError(error) {
  defaultLogger.error('Security testing suite failed.');
  const sanitizedMessage = sanitizeText(error?.message ?? error ?? 'Unknown error');
  if (sanitizedMessage) {
    defaultLogger.error(`Reason: ${sanitizedMessage}`);
  }

  const reportsDir = path.resolve(projectRoot, defaultConfig.zap.reportDirectory);
  const failureLogPath = path.join(reportsDir, 'pentest-suite-error.log');
  try {
    await mkdir(reportsDir, { recursive: true });
    const sanitizedStack = sanitizeText(error?.stack ?? sanitizedMessage ?? '');
    const sanitizedStdout = sanitizeText(error?.stdout ?? '');
    const sanitizedStderr = sanitizeText(error?.stderr ?? '');
    const logContents = [
      new Date().toISOString(),
      sanitizedStack || 'No stack trace provided.',
      sanitizedStdout ? `STDOUT:\n${sanitizedStdout}` : '',
      sanitizedStderr ? `STDERR:\n${sanitizedStderr}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    await writeFile(failureLogPath, `${logContents}\n`, { flag: 'a' });
    defaultLogger.error('A sanitized error log was saved to security/reports/pentest-suite-error.log.');
  } catch (writeError) {
    defaultLogger.error('Unable to persist sanitized failure log.');
  }
  process.exitCode = 1;
}

if (path.resolve(process.argv[1] ?? '') === __filename) {
  main().catch((error) => handleSuiteError(error));
}

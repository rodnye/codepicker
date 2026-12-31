import { randomBytes } from 'crypto';
import { readFile } from 'fs/promises';
import { createServer, IncomingMessage, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import path from 'path';
import readline from 'readline';
import { loadHarness, ringBell } from './agent';
import { parseBlocks, ParsedBlock } from './apply';
import { displaySafe } from '../confirm';
import { formatReport } from '../report';
import { ConfirmAnswer, runBlocks } from '../run';
import { SkillFilter } from '../utils/skills';

export const DEFAULT_WEB_PORT = 4321;
const MAX_BODY = 5 * 1024 * 1024;
const MAX_LOG = 100000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

export interface WebAgentOptions {
  dir: string;
  yes: boolean;
  port: number;
  /** ring the terminal bell when a run finishes */
  sound?: boolean;
  skillFilter?: SkillFilter;
}

export interface WebAgent {
  port: number;
  token: string;
  close: () => Promise<void>;
}

interface Pending {
  id: number;
  command: string;
  description?: string;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error('Response is too large.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf-8');
};

/**
 * Local web page to paste AI responses and copy reports back, meant to be
 * reached through an SSH tunnel. It only listens on 127.0.0.1
 */
export const startWebAgent = async (
  options: WebAgentOptions,
): Promise<WebAgent> => {
  const harness = await loadHarness(options.dir, options.skillFilter);
  const page = await readFile(
    path.join(__dirname, '..', '..', 'assets', 'web.html'),
    'utf-8',
  );
  const token = randomBytes(24).toString('hex');

  const state = {
    running: false,
    /** finished runs: the page detects even those shorter than its polling */
    runs: 0,
    log: '',
    report: '',
    pending: undefined as Pending | undefined,
  };
  let answerPending: ((answer: ConfirmAnswer) => void) | undefined;
  let controller: AbortController | undefined;
  let current: Promise<void> = Promise.resolve();
  let nextId = 0;

  const log = (text: string) => {
    state.log = (state.log + displaySafe(text)).slice(-MAX_LOG);
  };

  const answer = (value: ConfirmAnswer) => {
    state.pending = undefined;
    answerPending?.(value);
    answerPending = undefined;
  };

  const interrupt = () => {
    controller?.abort();
    answer('interrupt');
  };

  const execute = async (blocks: ParsedBlock[]) => {
    controller = new AbortController();
    let acceptAll = options.yes;
    try {
      const result = await runBlocks(blocks, options.dir, {
        signal: controller.signal,
        skillFilter: options.skillFilter,
        confirm: (block) => {
          if (acceptAll) return Promise.resolve('all');
          return new Promise<ConfirmAnswer>((resolve) => {
            answerPending = (value) => {
              if (value === 'all') acceptAll = true;
              resolve(value);
            };
            state.pending = {
              id: ++nextId,
              command: displaySafe(block.command),
              description: block.description,
            };
            console.log('? A command is waiting for confirmation in the page.');
          });
        },
        onStepStart: (step) => {
          if (step.kind === 'shell') log(`\n$ ${step.command}\n`);
        },
        onStepDone: (step) => log(`[${step.status}] ${step.kind}\n`),
        onStdout: log,
        onStderr: log,
      });
      state.report = formatReport(result);
      console.log(`${result.ok ? '✔' : '✖'} Report ready in the page.`);
    } catch (error) {
      log(`\nError: ${errorMessage(error)}\n`);
      console.error('✖ Error:', errorMessage(error));
    } finally {
      state.running = false;
      state.runs++;
      if (options.sound) ringBell();
    }
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, body: object) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(body));
    };

    // reject other host names (DNS rebinding) and other sites
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (
      !LOCAL_HOSTS.includes(host.split(':')[0]) ||
      (origin !== undefined && origin !== `http://${host}`)
    ) {
      return send(403, { error: 'Forbidden' });
    }

    const route = `${req.method} ${req.url}`;

    // the page holds no data: the token travels in the URL fragment
    if (route === 'GET /') {
      const nonce = randomBytes(16).toString('base64');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'`,
      });
      return void res.end(page.replace('__NONCE__', nonce));
    }

    if (req.headers['x-token'] !== token) {
      return send(401, { error: 'Invalid token' });
    }

    if (route === 'GET /api/harness') return send(200, { harness });
    if (route === 'GET /api/state') return send(200, state);

    if (route === 'POST /api/apply') {
      const content = (await readBody(req)).replace(/\r\n/g, '\n');
      if (state.running) return send(409, { error: 'A response is running.' });
      const blocks = parseBlocks(content);
      if (blocks.length === 0) {
        return send(400, { error: 'No Codepicker blocks found.' });
      }
      state.running = true;
      state.log = '';
      state.report = '';
      console.log(`\n● Response received: ${blocks.length} block(s).`);
      current = execute(blocks);
      return send(202, {});
    }

    if (route === 'POST /api/confirm') {
      const body = JSON.parse(await readBody(req));
      if (
        !state.pending ||
        body.id !== state.pending.id ||
        !['yes', 'no', 'all'].includes(body.answer)
      ) {
        return send(409, { error: 'Nothing to confirm.' });
      }
      answer(body.answer);
      return send(200, {});
    }

    if (route === 'POST /api/stop') {
      interrupt();
      return send(200, {});
    }

    send(404, { error: 'Not found' });
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: errorMessage(error) }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    port: (server.address() as AddressInfo).port,
    token,
    close: async () => {
      interrupt();
      await current;
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
};

/** Serve the page until Ctrl+C or Ctrl+D */
export const runWebAgent = async (options: WebAgentOptions): Promise<void> => {
  const agent = await startWebAgent(options);
  const { port, token } = agent;

  console.log(
    `✔ Web bridge ready.\n\n` +
      `→ On your computer, open a tunnel:\n` +
      `    ssh -L ${port}:localhost:${port} user@your-server\n` +
      `→ Then open:\n` +
      `    http://localhost:${port}/#${token}\n\n` +
      '(Ctrl+C or Ctrl+D to exit)',
  );
  if (options.yes) {
    console.log('⚠ -y: shell commands will run without asking.');
  }

  await new Promise<void>((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const stop = () => {
      process.off('SIGINT', stop);
      rl.off('close', stop);
      rl.close();
      resolve();
    };
    rl.on('SIGINT', stop);
    rl.on('close', stop);
    process.on('SIGINT', stop);
  });

  await agent.close();
  console.log('\nAgent stopped.');
};

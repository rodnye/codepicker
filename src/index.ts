#!/usr/bin/env node

import { main } from './main';
import { pickFiles, PickOptions } from './commands/pick';
import {
  applyFiles,
  parseCodeBlocks,
  ApplyResult,
  applyBlocks,
  parseBlocks,
  ApplyBlocksResult,
  ApplyBlocksOptions,
  ParsedBlock,
  ParsedShellBlock,
} from './commands/apply';
import {
  runBlocks,
  RunBlocksResult,
  RunBlocksOptions,
  Step,
  ConfirmAnswer,
} from './run';
import { runCommand, CommandResult } from './shell';
import { formatReport } from './report';

export {
  pickFiles,
  applyFiles,
  parseCodeBlocks,
  applyBlocks,
  parseBlocks,
  runBlocks,
  runCommand,
  formatReport,
};
export type {
  PickOptions,
  ApplyResult,
  ApplyBlocksResult,
  ApplyBlocksOptions,
  ParsedBlock,
  ParsedShellBlock,
  RunBlocksResult,
  RunBlocksOptions,
  Step,
  ConfirmAnswer,
  CommandResult,
};

// if CLI
if (require.main === module) {
  main();
}

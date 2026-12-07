#!/usr/bin/env node

import { main } from './main';
import { pickFiles, PickOptions } from './pick';
import {
  applyFiles,
  parseCodeBlocks,
  ApplyResult,
  applyBlocks,
  parseBlocks,
  ApplyBlocksResult,
  ApplyBlocksOptions,
  ParsedBlock,
} from './apply';

export { pickFiles, applyFiles, parseCodeBlocks, applyBlocks, parseBlocks };
export type {
  PickOptions,
  ApplyResult,
  ApplyBlocksResult,
  ApplyBlocksOptions,
  ParsedBlock,
};

// if CLI
if (require.main === module) {
  main();
}

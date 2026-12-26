#!/usr/bin/env node
import { buildProgram } from "./program.js";

void buildProgram().parseAsync(process.argv);

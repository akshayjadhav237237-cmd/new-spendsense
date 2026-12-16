import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const loaderPath = path.resolve(process.cwd(), 'src/features/heatmap/__tests__/loader.mjs');
register(pathToFileURL(loaderPath));

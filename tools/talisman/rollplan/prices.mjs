// market.mjs for the command-line tools (Node): what each core and orb costs, with the game data's own action records unless others are given.
import { readData } from './game-data.mjs';
import * as pure from './market.mjs';

export const { planItems, coinStep, toSteps } = pure;
export const marketPrices = (market, items, actions = readData('actionDetailMap.json')) => pure.marketPrices(market, items, actions);

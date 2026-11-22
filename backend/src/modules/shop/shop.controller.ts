/** Thin HTTP layer for the turf's shop: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import { buyBody, claimMachineBody, markOrderBody, stockBody } from './shop.schema.js';
import * as shop from './shop.service.js';

export const buy = handle(buyBody, 'Add something to your order.', ({ db, input }) => shop.buy(db, input));
export const markOrder = handle(markOrderBody, 'Pick what happened to the order.', ({ db, input }) => shop.markOrder(db, input.order, input.status));
export const setStock = handle(stockBody, 'Enter how many are in stock.', ({ db, input }) => shop.setStock(db, input.item, input.stock));
export const claimMachine = handle(claimMachineBody, 'Enter the pairing code on the machine.', ({ db, input }) => shop.claimMachine(db, input));

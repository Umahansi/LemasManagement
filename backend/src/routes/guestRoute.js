"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const Guest_1 = __importDefault(require("../models/Guest"));
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
/**
 * @swagger
 * /api/guests:
 *  get:
 *    summary: Get all Guests
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: A list of guests
 */
router.get('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        let propertyId = req.query.propertyId;
        if (Array.isArray(propertyId))
            propertyId = propertyId[0];
        const filter = {};
        if (propertyId)
            filter.propertyId = propertyId;
        const guests = yield Guest_1.default.find(filter);
        res.json(guests);
    }
    catch (error) {
        res.status(500).json({ message: 'Error fetching guests' });
    }
}));
exports.default = router;
//# sourceMappingURL=guestRoute.js.map
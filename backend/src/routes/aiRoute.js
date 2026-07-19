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
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const aiService_1 = require("../aiService");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Available to any logged-in user, staff included - the AI assistant isn't
// admin-restricted.
router.use(auth_1.authenticate);
/**
 * @swagger
 * /api/ai/ask:
 *  post:
 *    tags:
 *      - AI
 *    summary: ask questin from gemini
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              question:
 *                type: string
 *    responses:
 *      200:
 *        description: posted successfuly
 */
router.post('/ask', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const question = req.body.question;
        const answer = yield (0, aiService_1.askAI)(question);
        res.json({ answer });
    }
    catch (error) {
        console.error('AI Error:', error);
        res.status(500).json({ message: 'Error coonecting the agent.' });
    }
}));
exports.default = router;
//# sourceMappingURL=aiRoute.js.map
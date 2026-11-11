import {  Router, Request, Response } from "express"
import {askAI} from './aiService'
import { authenticate, requireStaff } from '../auth/auth'

const router = Router()
// Available to any logged-in user, staff included - the AI assistant isn't
// admin-restricted.
router.use(authenticate, requireStaff)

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


router.post('/ask',async (req,res) =>{
    try{
        const question = req.body.question
        const answer = await askAI(question)
        res.json({answer})


    }catch (error){
        console.error('AI Error:', error)
        res.status(500).json({message: 'Error coonecting the agent.'})
    }
})

export default router;
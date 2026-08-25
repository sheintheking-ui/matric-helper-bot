require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { GoogleGenAI } = require('@google/genai');
const fs = require('fs');
const path = require('path');

console.log("🤖 Bot is starting up...");

// Initialize Telegram Bot & Free Gemini Client
const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ✅ In-memory session tracking to prevent Telegram 64-byte callback overflow errors
const userAiSessions = new Map();

// Helper function to safely read JSON files
function loadJsonFile(filename) {
    try {
        const filePath = path.join(__dirname, filename);
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    } catch (error) {
        console.error(`Error reading ${filename}:`, error);
    }
    return null;
}

// Global Knowledge Base Loading (Unified Bilingual Master Mode using 'en' files)
const db = {
    en: { 
        qa: loadJsonFile('qa_en.json') || [], 
        guide: loadJsonFile('guide_en.json') || {} 
    }
};

console.log("✅ Master bilingual knowledge assets mounted successfully.");

// ==========================================
// METHOD 1: BILINGUAL NUMBERED MENU UTILITIES
// ==========================================

function sendMainMenu(chatId) {
    let text = "📚 *Main Menu / முதன்மை மெனு*\n\n";
    const categories = Object.keys(db['en'].guide);
    const keyboardRow = [];

    categories.forEach((key, index) => {
        const itemNumber = index + 1;
        const categoryTitle = db['en'].guide[key].title || key;
        text += `${itemNumber}. ${categoryTitle}\n\n`;

        keyboardRow.push({
            text: `${itemNumber}️⃣`,
            callback_data: `menu:${key}`
        });
    });

    text += "👇 Select a number category / ஒரு எண்ணைத் தேர்ந்தெடுக்கவும்:";

    const inlineKeyboard = [];
    for (let i = 0; i < keyboardRow.length; i += 4) {
        inlineKeyboard.push(keyboardRow.slice(i, i + 4));
    }

    bot.sendMessage(chatId, text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } });
}

function sendSubMenu(chatId, categoryKey) {
    const category = db['en'].guide[categoryKey];
    if (!category) return bot.sendMessage(chatId, "Error loading menu category.");

    let text = `📍 *${category.title}*\n\n`;
    const keyboardRow = [];
    let itemNumber = 1;

    Object.keys(category).forEach((key) => {
        if (key !== 'title') {
            const subTopicLabel = category[key].info?.label || category[key].label || key;
            text += `${itemNumber}. ${subTopicLabel}\n\n`;

            keyboardRow.push({
                text: `${itemNumber}️⃣`,
                callback_data: `sub:${categoryKey}:${key}`
            });
            itemNumber++;
        }
    });

    text += "👇 Select a topic number / விவரங்களைக் காண எண்ணைத் தேர்ந்தெடுக்கவும்:";

    const inlineKeyboard = [];
    for (let i = 0; i < keyboardRow.length; i += 4) {
        inlineKeyboard.push(keyboardRow.slice(i, i + 4));
    }
    inlineKeyboard.push([{ text: "⬅️ Main Menu / முதன்மை மெனு", callback_data: "menu:main" }]);

    bot.sendMessage(chatId, text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } });
}

// ==========================================
// SEARCH LOGIC (METHOD 2 & 3 WITH AI GATING)
// ==========================================

async function handleIncomingQuery(chatId, userText) {
    const query = userText.toLowerCase().trim();

    // --- INSTANT KEYWORD INTERCEPTOR FOR 'GRAB' ---
    if (query.includes('grab')) {
        console.log("🚖 'Grab' keyword detected via text query! Dispatching driver screenshots directly...");
        
        const imagePath1 = path.join(__dirname, 'images', 'grab_drivers.jpg');
        const imagePath2 = path.join(__dirname, 'images', 'grab_drivers2.jpg');
        const travellingData = db['en'].guide['travelling_info']?.info?.content 
                               || "Here are your trusted Grab driver contacts / இதோ உங்கள் நம்பகமான கிராப் டிரைவர் தொடர்புகள்:";

        if (fs.existsSync(imagePath1)) {
            return bot.sendPhoto(chatId, imagePath1, { 
                caption: travellingData, 
                parse_mode: 'Markdown' 
            }).then(() => {
                if (fs.existsSync(imagePath2)) {
                    bot.sendPhoto(chatId, imagePath2);
                }
            }).catch(err => console.error("Error dispatching query photo sequence:", err));
        }
    }

    // --- PRIORITY 1: Upgraded Bilingual Q&A Database Keyword Multi-Search ---
    const qaMatches = db['en'].qa.filter(item => 
        item.keywords.some(keyword => query.includes(keyword.toLowerCase()))
    );

    if (qaMatches.length > 0) {
        console.log(`🎯 Found ${qaMatches.length} match(es) in Bilingual QA Database for: "${query}"`);
        
        let responseText = `ℹ️ I found the following question(s) related to "${userText}" / கீழே உள்ள கேள்வி(கள்) தொடர்புடையவை:\n\n`;
        const keyboardRow = [];

        qaMatches.forEach((match, index) => {
            const itemNumber = index + 1;
            responseText += `${itemNumber}. ${match.question}\n\n`;
            
            keyboardRow.push({
                text: `${itemNumber}️⃣`,
                callback_data: `qaview:${match.id}`
            });
        });

        responseText += `👇 Select a number to view the full question & answer:`;
        
        const inlineKeyboard = [];
        for (let i = 0; i < keyboardRow.length; i += 4) {
            inlineKeyboard.push(keyboardRow.slice(i, i + 4));
        }
        
        return bot.sendMessage(chatId, responseText, {
            reply_markup: { inline_keyboard: inlineKeyboard }
        });
    }

    // --- PRIORITY 2: Full Matric Guide Broad Field Keyword Search (Fallback Search) ---
    let matchesFound = [];
    for (const [catKey, catContent] of Object.entries(db['en'].guide)) {
        for (const [subKey, topicObj] of Object.entries(catContent)) {
            if (subKey !== 'title' && topicObj) {
                const targetContent = topicObj.info?.content || topicObj.content;
                const targetLabel = topicObj.info?.label || topicObj.label || subKey.toUpperCase();
                
                if (typeof targetContent === 'string') {
                    const searchKeyNormalized = subKey.replace(/_/g, ' ');
                    if (query.includes(searchKeyNormalized) || searchKeyNormalized.includes(query)) {
                        matchesFound.push({ title: targetLabel, content: targetContent });
                    }
                }
            }
        }
    }

    if (matchesFound.length > 0) {
        let responseText = `ℹ️ I found information related to your search / தொடர்புடைய விவரங்களைக் கண்டறிந்தேன்:\n\n`;
        matchesFound.forEach(match => {
            responseText += `📌 *${match.title}*:\n\n${match.content}\n\n`;
        });
        return bot.sendMessage(chatId, responseText, { parse_mode: 'Markdown' });
    }

    // --- PRIORITY 3: GATED AI LIMIT PROTECTOR ---
    console.log("🛡️ Query missed local database. Storing text query in memory allocation...");
    
    // ✅ Store full question safely into memory mapped to the user ID
    userAiSessions.set(chatId, userText);

    const gateText = `❌ I couldn't find this inside the Matric Guide database / மேட்ரிக் வழிகாட்டியில் இதைக் கண்டறிய முடியவில்லை.\n\nWould you like to use our AI Feature to answer this? / கூகுள் ஜெமினி (AI) அம்சத்தைப் பயன்படுத்தி பதிலளிக்க விரும்புகிறீர்களா?`;
    const aiButtonLabel = "🤖 Yes, Ask AI / ஆம், AI மூலம் கேளுங்கள்";

    const keyboard = [
        [{ text: aiButtonLabel, callback_data: `askai:confirm` }],
        [{ text: "❌ No, Go to Menu / இல்லை, மெனுவிற்குச் செல்", callback_data: "menu:main" }]
    ];

    await bot.sendMessage(chatId, gateText, {
        reply_markup: { inline_keyboard: keyboard }
    });
}

// ==========================================
// CORE TELEGRAM MESSAGE ROUTING & COMMANDS
// ==========================================

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    const welcomeMsg = `👋 Welcome to your Matric Helper Bot! / உங்கள் மேட்ரிக் உதவி போட்க்கு வரவேற்கிறோம்!\n\nExplore your guidance metrics below:`;
    
    bot.sendMessage(chatId, welcomeMsg);
    sendMainMenu(chatId);
});

bot.on('message', (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text;

    if (!text || text.startsWith('/')) return; 

    handleIncomingQuery(chatId, text);
});

// ==========================================
// CALLBACK QUERIES (BUTTON CLICKS)
// ==========================================

bot.on('callback_query', async (callbackQuery) => {
    const msg = callbackQuery.message;
    const chatId = msg.chat.id;
    const data = callbackQuery.data;

    bot.answerCallbackQuery(callbackQuery.id);

    // Dynamic Q&A Selection Button Processing
    if (data.startsWith('qaview:')) {
        const questionId = data.split(':')[1];
        const match = db['en'].qa.find(item => String(item.id) === String(questionId));
        if (match) {
            const responsePayload = `❓ *Question / கேள்வி:* \n${match.question}\n\n====================\n\n${match.answer}`;
            return bot.sendMessage(chatId, responsePayload, { parse_mode: 'Markdown' });
        }
    }
    // Main Menu Trigger
    else if (data === 'menu:main') {
        sendMainMenu(chatId);
    }
    // Category Sub-Menu Rendering
    else if (data.startsWith('menu:')) {
        const categoryKey = data.split(':')[1];
        sendSubMenu(chatId, categoryKey);
    }
    // Direct Guidance Data Content Fetching with Local Multi-Image Support
    else if (data.startsWith('sub:')) {
        const [_, categoryKey, subKey] = data.split(':');
        const topicData = db['en'].guide[categoryKey]?.[subKey];
        const displayContent = topicData?.info?.content || topicData?.content;
        
        if (displayContent) {
            if (categoryKey === 'travelling_info' || subKey === 'travelling_info') {
                const imagePath1 = path.join(__dirname, 'images', 'grab_drivers.jpg');
                const imagePath2 = path.join(__dirname, 'images', 'grab_drivers2.jpg');
                
                if (fs.existsSync(imagePath1)) {
                    console.log("📸 Uploading first Grab drivers screenshot...");
                    bot.sendPhoto(chatId, imagePath1, { 
                        caption: displayContent, 
                        parse_mode: 'Markdown' 
                    }).then(() => {
                        if (fs.existsSync(imagePath2)) {
                            console.log("📸 Uploading second Grab drivers screenshot...");
                            bot.sendPhoto(chatId, imagePath2);
                        }
                    }).catch(err => console.error("Error sending photos sequentially:", err));
                } else {
                    bot.sendMessage(chatId, displayContent, { parse_mode: 'Markdown' });
                }
            } else {
                bot.sendMessage(chatId, displayContent, { parse_mode: 'Markdown' });
            }
        }
    }
    // ✅ Gated AI Call Trigger (Now with absolute protection against limits!)
    else if (data === 'askai:confirm') {
        const activeQuery = userAiSessions.get(chatId);
        
        if (!activeQuery) {
            return bot.sendMessage(chatId, "Session missing. Please type your question again. / காலாவதியானது, தயவுசெய்து உங்கள் கேள்வியை மீண்டும் தட்டச்சு செய்யவும்.");
        }

        await bot.sendChatAction(chatId, 'typing');
        
        try {
            console.log(`🤖 Running Gemini pipeline generation for: "${activeQuery}"`);
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: [activeQuery],
                config: {
                    systemInstruction: `You are an expert, friendly educational chatbot for Malaysian matriculation students. Provide clear definitions, guidance, and assistance. Respond in a brief, mixed bilingual format (English and Tamil). You must begin your reply text with exactly: "⚠️ This answer is not from the Matric Guide. Based on general knowledge:\n\n"`
                }
            });

            bot.sendMessage(chatId, response.text);
            // Clear memory space after usage
            userAiSessions.delete(chatId);
        } catch (error) {
            console.error("Gemini runtime error:", error);
            bot.sendMessage(chatId, "Sorry, I ran into an error generating that from the AI module. / பொழுதுபோக்கு பிழை ஏற்பட்டுள்ளது.");
        }
    }
});

console.log("✅ Matric Helper Bot is running smoothly via Polling Mode");
// ==========================================
// RENDER PORT BINDING FIX
// ==========================================
const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
    res.send('🤖 Matric Helper Bot is alive and running 24/7!');
});

app.listen(PORT, () => {
    console.log(`🌍 Express web server listening on port ${PORT}`);
});
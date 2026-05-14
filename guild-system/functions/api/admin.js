// Cloudflare Pages Functions: 特权审计接口 (CORS修复防弹版)

export async function onRequest(context) {
    const { request, env } = context;

    // 1. 解决部分浏览器拦截问题
    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Content-Type': 'application/json;charset=UTF-8'
    };

    // 2. 处理浏览器的预检请求 (OPTIONS)
    if (request.method === 'OPTIONS') {
        return new Response(null, { headers: corsHeaders });
    }

    try {
        // 3. 提取秘钥并进行防错打印
        const secretKey = env.ADMIN_SECRET;
        const providedKey = request.headers.get('Authorization');

        // 【调试后门】如果环境里根本没配置这个密码，直接拒绝，避免静默失败
        if (typeof secretKey === 'undefined' || secretKey === '') {
             return new Response(JSON.stringify({ error: "云端未检测到 ADMIN_SECRET 环境变量配置，请去 Cloudflare 后台设置" }), { status: 500, headers: corsHeaders });
        }

        // 核心校验
        if (providedKey !== secretKey) {
            return new Response(JSON.stringify({ 
                error: "Access Denied: 密钥不匹配或越权访问",
                // 仅为了调试，如果你确定密码没错，看看云端读取到了什么
                // debug_provided: providedKey
            }), { status: 403, headers: corsHeaders });
        }

        // 4. 解析业务参数
        const url = new URL(request.url);
        const questId = url.searchParams.get('id') || 'G-001';
        const dbKey = `QUEST_STATE_${questId}`;

        // ==========================================
        // GET: 提取无掩码完整账本
        // ==========================================
        if (request.method === 'GET') {
            let state = await env.GUILD_DB.get(dbKey, { type: "json" });
            if (!state) state = { hunters: [] };
            return new Response(JSON.stringify(state), { headers: corsHeaders });
        }

        // ==========================================
        // POST: 强行篡改底层状态
        // ==========================================
        if (request.method === 'POST') {
            const body = await request.json();
            const targetEmail = body.email;
            const newStatus = body.status;

            let state = await env.GUILD_DB.get(dbKey, { type: "json" });
            if (!state) return new Response(JSON.stringify({ error: "账本为空" }), { status: 404, headers: corsHeaders });

            let updated = false;
            state.hunters = state.hunters.map(h => {
                if (h.email === targetEmail) {
                    h.status = newStatus;
                    updated = true;
                }
                return h;
            });

            if (!updated) {
                return new Response(JSON.stringify({ error: "未找到对应的猎人邮箱" }), { status: 404, headers: corsHeaders });
            }

            await env.GUILD_DB.put(dbKey, JSON.stringify(state));
            return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        }

        return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: corsHeaders });

    } catch (err) {
        return new Response(JSON.stringify({ error: "崩溃: " + err.message }), { status: 500, headers: corsHeaders });
    }
}
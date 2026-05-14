// Cloudflare Pages Functions
// 该文件处理 GET (获取账本) 和 POST (抢单写入) 两种请求

const MAX_SLOTS = 50;

// ==========================================
// 处理前端的数据拉取 (GET 请求)
// ==========================================
export async function onRequestGet(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const questId = url.searchParams.get('id');

    if (!questId) {
        return new Response(JSON.stringify({ error: "Missing quest ID" }), { status: 400 });
    }

    try {
        // 从 KV 数据库读取整个任务的聚合数据
        const dbKey = `QUEST_STATE_${questId}`;
        let state = await env.GUILD_DB.get(dbKey, { type: "json" });
        
        if (!state) {
            state = { hunters: [] }; // 初始空状态
        }

        // 防止前端泄露隐私
        const publicState = {
            hunters: state.hunters.map(h => ({
                name: h.name,
                timestamp: h.timestamp,
                status: h.status || 'PENDING'
            }))
        };

        return new Response(JSON.stringify(publicState), {
            headers: { 'Content-Type': 'application/json;charset=UTF-8' }
        });
    } catch (err) {
        return new Response(JSON.stringify({ error: "Database read failed" }), { status: 500 });
    }
}

// ==========================================
// 处理前端的抢单提交 (POST 请求)
// ==========================================
export async function onRequestPost(context) {
    const { request, env } = context;

    try {
        const formData = await request.formData();
        const questId = formData.get('quest_id');
        const name = formData.get('hunter_name');
        const email = formData.get('hunter_email');
        
        if (!questId || !name || !email) {
            return new Response('错误：参数不完整。', { status: 400 });
        }

        // 定义该任务的聚合锁键名
        const dbKey = `QUEST_STATE_${questId}`;

        // 1. 读取当前账本状态
        let state = await env.GUILD_DB.get(dbKey, { type: "json" });
        if (!state) {
            state = { hunters: [] };
        }

        // 2. 规则引擎：校验是否超卖（上限50人）
        if (state.hunters.length >= MAX_SLOTS) {
            return new Response('名额已满', { status: 403 });
        }

        // 3. 规则引擎：校验邮箱是否被注册过（防女巫攻击）
        const isEmailExists = state.hunters.some(hunter => hunter.email === email);
        if (isEmailExists) {
            return new Response('该邮箱已经接取过此任务', { status: 403 });
        }
        
        // 4. 校验用户名是否重复（可选防御）
        const isNameExists = state.hunters.some(hunter => hunter.name === name);
        if (isNameExists) {
            return new Response('该代号已被占用', { status: 403 });
        }

        // 5. 数据组装与覆写
        state.hunters.push({
            name: name.substring(0, 15), // 防恶意超长文本
            email: email,
            timestamp: new Date().toISOString(),
            status: 'PENDING' // 初始状态：等待上传凭证与审核
        });

        // 将更新后的全量数组写回 Cloudflare KV
        await env.GUILD_DB.put(dbKey, JSON.stringify(state));

        return new Response('OK', { status: 200 });

    } catch (err) {
        return new Response('嘻嘻，崩溃了', { status: 500 });
    }
}
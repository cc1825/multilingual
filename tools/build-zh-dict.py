#!/usr/bin/env python3
"""한중종합사전 데이터(CC BY-SA 4.0)에서 '중국어 읽기' 탭이 쓸 작은 단어 사전을 만든다.

입력: (기본) /workspace/.cache/hanja/hanjadict-data-2026.10.22-tsv/{zh_words,zh_senses}.tsv
      HANJADICT_TSV 환경변수로 경로를 바꿀 수 있습니다.
      받는 곳: https://github.com/ongocompany/hanjadict-data/releases (tsv.tar.gz)
출력: public/data/zh-dict.json
      { "meta": {...}, "w": { "森林": [["sēn lín", "숲"]], ... } }

넣는 것
- HSK 1~7 표제어(10,951개) 전체 — 아이가 만날 기본 어휘
- 그림책에 자주 나오는 낱말 화이트리스트(동물·음식·자연·가족·감정·행동 등)
- 고유명사(병음 첫 글자 대문자)·이체자·참조·성씨·양사 설명은 버린다.
- 아이에게 부적절한 낱말은 화이트리스트에 없으므로 들어오지 않는다.
"""
import csv
import json
import os
import re
import unicodedata
from collections import defaultdict
from datetime import date

SRC = os.environ.get("HANJADICT_TSV", "/workspace/.cache/hanja/hanjadict-data-2026.10.22-tsv")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "data", "zh-dict.json")

BAD = re.compile(
    r"(이체자|옛 이체자|참조|성씨|^양사|^CL:|^surname|variant of|^see |^used in|"
    r"약칭|^abbr|^old variant|姓氏|^역직|^비유적으로,)"
)

# 그림책·동화에 자주 나오는 낱말 (HSK 밖 포함)
EXTRA = """
小熊 小猪 小狗 小猫 小兔 小马 小羊 小鸭 小鸡 小鸟 小鱼 小虫 小鹿 小猴 小鼠
老鼠 大象 狮子 老虎 长颈鹿 斑马 河马 鳄鱼 青蛙 乌龟 蛇 狐狸 狼 熊 猫 狗 兔 马 羊 鸭 鸡 鸟 鱼 虫 鹿 猴 鼠
蝴蝶 蜜蜂 蚂蚁 蜻蜓 瓢虫 蜘蛛 蜗牛 毛毛虫 松鼠 刺猬 企鹅 海豚 鲸鱼 鲨鱼 螃蟹 章鱼 海星 恐龙 独角兽
蘑菇 胡萝卜 白菜 土豆 玉米 豆子 米饭 面条 面包 蛋糕 饼干 糖果 巧克力 冰淇淋 果汁 牛奶 鸡蛋 奶酪 水果
苹果 香蕉 葡萄 西瓜 草莓 橘子 桃子 梨 樱桃 柠檬 椰子 南瓜 番茄 黄瓜
爸爸 妈妈 爷爷 奶奶 外公 外婆 哥哥 姐姐 弟弟 妹妹 宝宝 叔叔 阿姨 家人 全家
眼睛 耳朵 鼻子 嘴巴 头发 牙齿 手指 脚趾 肚子 膝盖 肩膀 翅膀 尾巴 爪子 胡子
衣服 裤子 裙子 帽子 鞋子 袜子 围巾 手套 书包 雨伞 玩具 娃娃 积木 皮球 气球 风筝
太阳 月亮 星星 天空 云 彩虹 下雨 下雪 雪花 刮风 打雷 闪电 阳光 影子 森林 树林
大树 树叶 花朵 草地 小河 小溪 池塘 大海 沙滩 石头 沙子 山洞 山 河 湖 海 岛
房子 小屋 窗户 门口 花园 公园 学校 教室 商店 医院 厨房 卧室 桌子 椅子 床 杯子 碗
高兴 开心 快乐 难过 伤心 生气 害怕 惊喜 奇怪 害羞 骄傲 勇敢 温柔 安静 热闹 孤单
抱 拥抱 亲亲 牵手 微笑 大笑 哭 睡觉 起床 洗澡 刷牙 吃饭 喝水 跑步 跳 飞 游泳 爬 走
红色 蓝色 黄色 绿色 白色 黑色 粉色 紫色 橙色 棕色 金色 彩色
圆形 方形 三角形 心形 大小 长短 高矮 胖瘦 快慢 远近 多少
早上 中午 晚上 今天 明天 昨天 现在 以后 以前 从前 每天 有时候
一起 大声 小声 悄悄 慢慢 快快 轻轻 紧紧 好好 真的 非常 特别
故事 童话 秘密 礼物 生日 愿望 魔法 仙子 王子 公主 城堡 巨龙 骑士 宝藏 地图
""".split()

# 사전 뜻풀이가 어색해 직접 적는 낱말
OVERRIDE = {
    "故事": [["gù shi", "이야기"]],
    "从前": [["cóng qián", "옛날에 / 예전에"]],
    "兔子": [["tù zi", "토끼"]],
    "小熊": [["xiǎo xióng", "아기 곰 / 곰돌이"]],
    "小狗": [["xiǎo gǒu", "강아지"]],
    "小猫": [["xiǎo māo", "고양이"]],
    "妈妈": [["mā ma", "엄마"]],
    "爸爸": [["bà ba", "아빠"]],
    "慢慢": [["màn màn", "천천히"]],
    "慢慢地": [["màn màn de", "천천히"]],
    "悄悄": [["qiāo qiāo", "살며시 / 조용히"]],
    "开心": [["kāi xīn", "기뻐요 / 즐거워요"]],
    "高兴": [["gāo xìng", "기뻐요 / 좋아요"]],
    "害怕": [["hài pà", "무서워요"]],
    "难过": [["nán guò", "슬퍼요 / 속상해요"]],
    "勇敢": [["yǒng gǎn", "용감해요"]],
    "可爱": [["kě ài", "귀여워요"]],
    "漂亮": [["piào liang", "예뻐요"]],
    "一起": [["yì qǐ", "함께"]],
    "房子": [["fáng zi", "집"]],
    "森林": [["sēn lín", "숲"]],
    "蘑菇": [["mó gu", "버섯"]],
    "蝴蝶": [["hú dié", "나비"]],
    "小溪": [["xiǎo xī", "개울 / 실개천"]],
    "的": [["de", "~의"]],
    "了": [["le", "~했어요"]],
    "在": [["zài", "~에 / ~에서"]],
    "是": [["shì", "~이에요"]],
    "有": [["yǒu", "있어요"]],
    "和": [["hé", "그리고 / ~와"]],
    "我": [["wǒ", "나"]],
    "你": [["nǐ", "너"]],
    "他": [["tā", "그"]],
    "她": [["tā", "그녀"]],
    "它": [["tā", "그것"]],
    "这": [["zhè", "이"]],
    "那": [["nà", "저 / 그"]],
    "不": [["bù", "안"]],
    "很": [["hěn", "아주"]],
    "都": [["dōu", "모두"]],
    "也": [["yě", "~도"]],
    "就": [["jiù", "바로"]],
    "还": [["hái", "아직 / 또"]],
    "又": [["yòu", "또"]],
    "再": [["zài", "다시"]],
    "会": [["huì", "~할 수 있어요"]],
    "要": [["yào", "~하고 싶어요"]],
    "可以": [["kě yǐ", "~해도 돼요"]],
    "什么": [["shén me", "무엇"]],
    "怎么": [["zěn me", "어떻게"]],
    "一": [["yī", "하나 / 한"]],
    "一个": [["yí gè", "한 개"]],
    "一只": [["yì zhī", "한 마리"]],
    "里": [["lǐ", "안 / 속"]],
    "上": [["shàng", "위"]],
    "下": [["xià", "아래"]],
    "中": [["zhōng", "가운데"]],
    "大": [["dà", "커요"]],
    "小": [["xiǎo", "작아요"]],
    "好": [["hǎo", "좋아요"]],
    "住在": [["zhù zài", "살아요"]],
    "觉得": [["jué de", "~라고 느껴요"]],
    "看见": [["kàn jiàn", "보다"]],
    "说话": [["shuō huà", "말해요"]],
    "笑": [["xiào", "웃어요"]],
    "走": [["zǒu", "걸어요"]],
    "问": [["wèn", "물어봐요"]],
    "愿意": [["yuàn yì", "~하고 싶어요"]],
    "下来": [["xià lái", "내려와요"]],
    "玩": [["wán", "놀아요"]],
    "草地": [["cǎo dì", "풀밭"]],
    "银色": [["yín sè", "은색"]],
    "光": [["guāng", "빛"]],
    "圆": [["yuán", "둥글어요"]],
    "亮": [["liàng", "밝아요"]],
    "抬头": [["tái tóu", "고개를 들어요"]],
    "水": [["shuǐ", "물"]],
    "里": [["lǐ", "안 / 속"]],
    "跟": [["gēn", "따라"]],
    "跟着": [["gēn zhe", "따라가요"]],
}


def clean_gloss(text):
    t = (text or "").strip()
    t = re.sub(r"^\([^)]{1,12}\)\s*", "", t)  # 앞머리 (문어) 같은 표지
    for sep in (";", "；", ","):
        if sep in t:
            head = t.split(sep)[0].strip()
            if head:
                t = head
    t = re.sub(r"\s*\([^)]*\)\s*$", "", t)
    t = t.replace("…", "").strip(" .。·")
    return t


def is_cjk(ch):
    return "\u4e00" <= ch <= "\u9fff"


def main():
    senses = defaultdict(list)
    with open(f"{SRC}/zh_senses.tsv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            senses[row["word_id"]].append((int(row["ord"]), row["ko"] or "", row["en"] or ""))

    extra = set(EXTRA)
    collected = defaultdict(list)  # word -> [(rank, pinyin, [glosses])]
    stats = {"hsk": 0, "extra": 0}
    with open(f"{SRC}/zh_words.tsv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            word = (row["simplified"] or "").strip()
            pinyin = (row["pinyin"] or "").strip()
            if not word or not pinyin or len(word) > 4:
                continue
            if any(not is_cjk(ch) for ch in word):
                continue
            try:
                rank = int(row["rank"])
            except ValueError:
                continue
            hsk = rank < 8_000_000
            if not hsk and word not in extra:
                continue
            if pinyin[0].isupper():  # 고유명사
                continue
            glosses = []
            for _ord, ko, en in sorted(senses.get(row["id"], [])):
                if not ko or BAD.search(ko) or BAD.search(en):
                    continue
                g = clean_gloss(ko)
                if not g or len(g) > 16 or g in glosses:
                    continue
                glosses.append(g)
                if len(glosses) >= 2:
                    break
            if not glosses:
                continue
            collected[word].append((rank, " ".join(pinyin.split()), glosses))
            stats["hsk" if hsk else "extra"] += 1

    out = {}
    for word, rows in collected.items():
        rows.sort(key=lambda r: r[0])  # 흔한 뜻이 먼저
        seen = set()
        keep = []
        for _rank, p, glosses in rows:
            key = p.replace(" ", "").lower()
            if key in seen:
                continue
            seen.add(key)
            keep.append([p, " / ".join(glosses)])
        out[word] = keep[:2]
    out.update(OVERRIDE)

    payload = {
        "meta": {
            "title": "중국어 읽기 단어 사전",
            "built": date.today().isoformat(),
            "entries": len(out),
            "source": "한중종합사전 사전 데이터(국립국어원 표준국어대사전·한국어기초사전, CC-CEDICT, Unicode Unihan 기반) · CC BY-SA 4.0",
            "license": "CC BY-SA 4.0",
            "scope": "HSK 1~7 표제어 + 그림책 낱말 화이트리스트",
        },
        "w": out,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print("entries:", len(out), "size:", round(os.path.getsize(OUT) / 1024, 1), "KB", stats)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
tools/build-learning-tables.py

'오늘의 코스' 할 일과 '매일 5분 말하기 카드' 문장의 원본입니다.

이 파일 하나에서 세 가지를 만듭니다.
  ① public/data/library.json 의 speaking · courseTasks  (노션을 못 읽을 때 쓰는 대체본)
  ② 노션에 붙일 표 4개(언어별 말하기 문장) + 1개(스텝별 코스 할 일)의 Markdown
  ③ 위 Markdown 을 담은 파일들 (tools/notion-tables/*.md)

실행
  python3 tools/build-learning-tables.py            # ① 과 ③ 을 함께 갱신
  python3 tools/build-learning-tables.py --print    # ③ 의 Markdown 을 화면에 보여 주기

표의 열 이름은 library.js 가 알아보는 이름과 같아야 합니다.
  말하기: 언어 · 단계 · 상황 · 문장 · 발음 · 한국어 뜻 · 팁
  코스  : 언어 · 단계 · 할 일 · 힌트
"""
import argparse
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'tools', 'notion-tables')

LANGS = [('ko', '한글'), ('en', '영어'), ('zh', '중국어'), ('fr', '프랑스어')]

# ---------------------------------------------------------------- 말하기 문장
# (상황, 문장, 발음, 한국어 뜻, 팁)
SPEAKING = {
    'ko': {
        1: [
            ('인사', '선생님, 안녕하세요.', '', '아침에 만나면 하는 첫 인사', '영어로는 Good morning, teacher.'),
            ('부탁', '화장실에 다녀와도 돼요?', '', '잠깐 다녀오겠다고 허락을 구하는 말', '영어로는 May I go to the bathroom?'),
            ('부탁', '물 마셔도 돼요?', '', '물을 마셔도 되는지 물어보는 말', '영어로는 Can I have some water?'),
            ('친구', '같이 놀자.', '', '친구에게 함께 놀자고 하는 말', '영어로는 Let’s play together.'),
            ('고마움', '고마워!', '', '도움을 받았을 때 하는 말', '영어로는 Thank you!'),
            ('부탁', '못 들었어요. 다시 말해 주세요.', '', '선생님 말씀을 놓쳤을 때', '영어로는 I didn’t hear you. Could you say it again?'),
            ('질문', '이거 뭐예요?', '', '처음 보는 것을 가리키며 묻는 말', '영어로는 What is this?'),
            ('친구', '같이 밥 먹자.', '', '급식 시간에 친구에게 하는 말', '영어로는 Let’s have lunch together.'),
        ],
        2: [
            ('질문', '선생님, 이거 어떻게 해요?', '', '방법을 모를 때 묻는 말', '영어로는 How do I do this?'),
            ('부탁', '제가 발표해도 돼요?', '', '발표하고 싶다고 먼저 말하는 표현', '영어로는 May I present?'),
            ('부탁', '연필 좀 빌려 줄 수 있어요?', '', '준비물이 없을 때 친구에게', '영어로는 Can I borrow your pencil?'),
            ('알림', '숙제를 집에 두고 왔어요.', '', '준비물을 못 가져왔다고 알리는 말', '영어로는 I left my homework at home.'),
            ('질문', '모르는 낱말이 있어요.', '', '이해가 안 되는 낱말이 있다고 알리기', '영어로는 There is a word I don’t know.'),
            ('확인', '다 했어요. 이제 뭐 해요?', '', '할 일을 끝내고 다음을 묻는 말', '영어로는 I’m done. What should I do next?'),
            ('부탁', '선생님, 물 좀 주세요.', '', '물을 부탁드리는 정중한 말', '영어로는 May I have some water, please?'),
            ('질문', '제 차례예요?', '', '순서를 확인하는 말', '영어로는 Is it my turn?'),
        ],
        3: [
            ('질문', '선생님, 이 부분을 다시 설명해 주시겠어요?', '', '이해가 안 되는 부분을 정중히 다시 묻기', '영어로는 Could you explain this part again?'),
            ('의견', '제 생각에는 그 이유가 맞는 것 같아요.', '', '내 생각을 조심스럽게 말하는 표현', '영어로는 I think that reason is right.'),
            ('부탁', '모둠에서 제가 기록을 맡아도 될까요?', '', '모둠 활동에서 역할을 자원하기', '영어로는 Can I be the note-taker for our group?'),
            ('의견', '친구 말에 덧붙이고 싶은 게 있어요.', '', '‘덧붙이다’는 말에 더 보탠다는 뜻', '영어로는 I’d like to add to what my friend said.'),
            ('질문', '질문이 하나 있는데, 지금 물어봐도 될까요?', '', '수업 중에 질문해도 되는지 먼저 묻기', '영어로는 I have a question. May I ask now?'),
            ('알림', '준비물을 아직 다 못 가져왔어요.', '', '다 못 챙겼다고 솔직히 말하기', '영어로는 I haven’t brought all my supplies yet.'),
            ('질문', '이 낱말이 무슨 뜻이에요?', '', '낱말의 뜻을 묻는 말', '영어로는 What does this word mean?'),
            ('부탁', '친구랑 같이 발표해도 돼요?', '', '짝과 함께 발표하고 싶을 때', '영어로는 Can I present with my partner?'),
        ],
        4: [
            ('발표', '발표 자료를 순서대로 정리해서 보여 드리겠습니다.', '', '발표를 시작하며 순서를 알리는 말', '영어로는 I’ll show you my slides in order.'),
            ('의견', '이 의견에 반대하는 이유를 한 가지 말씀드릴게요.', '', '반대 의견을 정중히 말하는 표현', '영어로는 I’d like to give one reason why I disagree.'),
            ('제안', '모둠별로 역할을 나누는 게 좋겠습니다.', '', '더 잘하려고 방법을 제안하는 말', '영어로는 I think we should divide the roles.'),
            ('질문', '방금 말한 내용을 예를 들어 다시 설명해 주실 수 있나요?', '', '예를 들어 달라고 정중히 부탁하기', '영어로는 Could you explain that again with an example?'),
            ('정리', '시간이 부족해서 다음 시간에 이어서 하면 좋겠습니다.', '', '남은 일을 다음으로 미루자고 정리하기', '영어로는 We’re short on time, so let’s continue next class.'),
            ('발표', '제가 조사한 내용을 근거로 정리해 보았습니다.', '', '‘근거’는 판단의 바탕이 되는 사실', '영어로는 I organized this based on what I researched.'),
            ('발표', '제가 정리한 내용을 칠판에 써도 될까요?', '', '칠판에 쓰겠다고 허락을 구하기', '영어로는 May I write my summary on the board?'),
            ('듣기', '다른 모둠 발표를 들으면서 메모해도 돼요?', '', '메모하며 들을 때의 예절을 묻는 말', '영어로는 May I take notes while the other group presents?'),
        ],
    },
    'en': {
        1: [
            ('인사', 'Hello! My name is Candy.', '헬로! 마이 네임 이즈 캔디', '안녕! 내 이름은 캔디야', 'My name is 대신 I’m Candy. 라고 해도 좋아요.'),
            ('부탁', 'Can I have some water, please?', '캔 아이 해브 썸 워터, 플리즈', '물 좀 주시겠어요?', 'please 를 붙이면 더 정중해져요.'),
            ('고마움', 'Thank you!', '땡큐!', '고마워!', 'You’re welcome. 으로 대답해요.'),
            ('부탁', 'May I go to the bathroom?', '메이 아이 고 투 더 배스룸', '화장실에 가도 돼요?', 'May I ~? 는 선생님께 쓰는 공손한 말이에요.'),
            ('알림', 'I don’t know.', '아이 돈트 노우', '모르겠어요', 'I’m not sure. 도 같은 뜻이에요.'),
            ('인사', 'Good morning, teacher!', '굿 모닝, 티처', '선생님, 좋은 아침이에요!', '영어권 학교에서는 Good morning, Ms. Kim 처럼 이름을 붙여요.'),
            ('질문', 'What’s your name?', '왓츠 유어 네임', '이름이 뭐야?', 'My name is ~. 로 대답해요.'),
            ('친구', 'Let’s play together!', '렛츠 플레이 투게더', '같이 놀자!', 'Let’s + 동사원형 은 ‘~하자’예요.'),
        ],
        2: [
            ('부탁', 'Can you help me, please?', '캔 유 헬프 미, 플리즈', '도와줄 수 있어요?', 'Can you ~? 는 친구에게 편하게 부탁하는 말이에요.'),
            ('사과', 'I’m sorry I’m late.', '아임 쏘리 아임 레이트', '늦어서 미안해요', 'late 대신 I’m sorry I was absent. 로도 써요.'),
            ('질문', 'What page are we on?', '왓 페이지 아 위 온', '몇 쪽이에요?', 'page 앞에 on 을 써요.'),
            ('부탁', 'Can I borrow your pencil?', '캔 아이 보로우 유어 펜슬', '연필 빌려 줄 수 있어요?', 'borrow 는 빌리다, lend 는 빌려주다예요.'),
            ('확인', 'I finished. What should I do next?', '아이 피니시트. 왓 슈드 아이 두 넥스트', '다 했어요. 이제 뭐 해요?', 'be done 대신 I finished. 를 써도 돼요.'),
            ('질문', 'How do you say this in English?', '하우 두 유 세이 디스 인 잉글리시', '이거 영어로 뭐라고 해요?', '한국어 낱말을 가리키며 물어보세요.'),
            ('부탁', 'Can I go to the nurse’s office?', '캔 아이 고 투 더 너시즈 오피스', '보건실에 가도 돼요?', 'nurse’s office 는 보건실이에요.'),
            ('확인', 'Is this correct?', '이즈 디스 커렉트', '이거 맞아요?', 'Is this right? 도 같은 뜻이에요.'),
        ],
        3: [
            ('부탁', 'Could you explain that again, please?', '쿠드 유 익스플레인 댓 어겐, 플리즈', '다시 설명해 주시겠어요?', 'Could you ~? 는 Can you ~? 보다 공손해요.'),
            ('의견', 'I think the answer is B because the story says so.', '아이 씽크 디 앤서 이즈 비 비코즈 더 스토리 세이즈 쏘', '이야기에 그렇게 나와서 답은 B인 것 같아요', 'because 뒤에 근거를 붙이면 의견이 분명해져요.'),
            ('부탁', 'Can I work with a partner?', '캔 아이 워크 위드 어 파트너', '짝이랑 같이 해도 돼요?', 'work with ~ 는 ~와 함께 하다예요.'),
            ('질문', 'I don’t understand this word. What does it mean?', '아이 돈트 언더스탠드 디스 워드. 왓 더즈 잇 민', '이 낱말을 모르겠어요. 무슨 뜻이에요?', 'mean 은 ‘뜻하다’라는 동사예요.'),
            ('부탁', 'May I share my idea with the class?', '메이 아이 셰어 마이 아이디어 위드 더 클래스', '제 생각을 반 친구들에게 말해도 돼요?', 'share 는 나누다, 함께 쓰다는 뜻이에요.'),
            ('알림', 'I need more time to finish.', '아이 니드 모어 타임 투 피니시', '끝내려면 시간이 더 필요해요', 'need more time 은 자주 쓰는 표현이에요.'),
            ('부탁', 'Can I read it out loud?', '캔 아이 리드 잇 아웃 라우드', '소리 내어 읽어도 돼요?', 'out loud 는 소리 내어라는 뜻이에요.'),
            ('질문', 'How much time do we have?', '하우 머치 타임 두 위 해브', '시간이 얼마나 남았어요?', 'How much time 은 시간의 양을 물을 때 써요.'),
        ],
        4: [
            ('부탁', 'Could you give me an example of what you mean?', '쿠드 유 기브 미 언 엑잠플 오브 왓 유 민', '무슨 말인지 예를 하나 들어 주시겠어요?', 'an example of ~ 는 ~의 예시예요.'),
            ('의견', 'In my opinion, we should start with the introduction.', '인 마이 어피니언, 위 슈드 스타트 위드 디 인트로덕션', '제 생각에는 서론부터 시작하는 게 좋겠어요', 'In my opinion 은 ‘내 생각에는’이라는 뜻이에요.'),
            ('제안', 'I’d like to add one more point to our group’s answer.', '아이드 라이크 투 애드 원 모어 포인트 투 아워 그룹스 앤서', '우리 모둠 답에 하나만 더 덧붙이고 싶어요', 'add a point 는 의견을 보태다는 뜻이에요.'),
            ('사과', 'Sorry to interrupt, but I have a question about the homework.', '쏘리 투 인터럽트, 벗 아이 해브 어 퀘스천 어바웃 더 홈워크', '끼어들어 죄송한데 숙제에 대해 질문이 있어요', 'interrupt 는 말을 끊고 끼어들다예요.'),
            ('제안', 'How should we divide the work for our project?', '하우 슈드 위 디바이드 더 워크 포 아워 프로젝트', '프로젝트 일을 어떻게 나눌까요?', 'divide the work 는 역할을 나누다는 뜻이에요.'),
            ('의견', 'I see your point, but I have a different idea.', '아이 시 유어 포인트, 벗 아이 해브 어 디프런트 아이디어', '네 말은 알겠는데, 나는 생각이 달라', 'I see your point 는 상대 의견을 인정하는 말이에요.'),
            ('발표', 'Can I present first today?', '캔 아이 프리젠트 퍼스트 투데이', '오늘 제가 먼저 발표해도 돼요?', 'present 는 발표하다라는 동사예요.'),
            ('발표', 'Our group’s answer is different. Can we explain why?', '아워 그룹스 앤서 이즈 디프런트. 캔 위 익스플레인 와이', '우리 모둠 답이 달라요. 이유를 설명해도 될까요?', 'explain why 로 이유를 설명한다고 해요.'),
        ],
    },
    'zh': {
        1: [
            ('인사', '老师好！', 'Lǎoshī hǎo!', '선생님, 안녕하세요', '아침에는 老师早! 라고도 해요.'),
            ('자기소개', '我叫Candy。', 'Wǒ jiào Candy.', '내 이름은 캔디야', '我叫 + 이름 으로 이름을 말해요.'),
            ('고마움', '谢谢！', 'Xièxie!', '고마워', '谢谢 대답은 不客气 (천만에요)예요.'),
            ('부탁', '我要喝水。', 'Wǒ yào hē shuǐ.', '물 마실래요', '我要 + 동사 는 ‘~할래요’예요.'),
            ('부탁', '我可以去洗手间吗？', 'Wǒ kěyǐ qù xǐshǒujiān ma?', '화장실에 가도 돼요?', '可以 ~ 吗? 는 허락을 구하는 말이에요.'),
            ('사과', '对不起。', 'Duìbuqǐ.', '미안해요', '가볍게는 不好意思 도 써요.'),
            ('알림', '我不懂。', 'Wǒ bù dǒng.', '못 알아들었어요', '不懂 은 이해하지 못하다예요.'),
            ('부탁', '请再说一遍。', 'Qǐng zài shuō yí biàn.', '다시 한 번 말해 주세요', '再 한 번 더, 一遍 한 번 이에요.'),
            ('질문', '这是什么？', 'Zhè shì shénme?', '이게 뭐예요?', '那是什么? 는 저게 뭐예요?예요.'),
            ('친구', '我们一起玩吧。', 'Wǒmen yìqǐ wán ba.', '같이 놀자', '吧 는 ‘~하자’를 부드럽게 만드는 말이에요.'),
        ],
        2: [
            ('질문', '老师，这个怎么做？', 'Lǎoshī, zhège zěnme zuò?', '선생님, 이거 어떻게 해요?', '怎么做 는 어떻게 하는지 묻는 말이에요.'),
            ('부탁', '我可以借一支铅笔吗？', 'Wǒ kěyǐ jiè yì zhī qiānbǐ ma?', '연필 하나 빌려도 돼요?', '支 는 연필·펜을 세는 단위예요.'),
            ('질문', '现在第几页？', 'Xiànzài dì jǐ yè?', '지금 몇 쪽이에요?', '第 + 숫자 는 서수를 만들어요.'),
            ('사과', '我迟到了，对不起。', 'Wǒ chídào le, duìbuqǐ.', '늦어서 미안해요', '迟到了 는 ‘지각했다’예요.'),
            ('확인', '我写完了。接下来做什么？', 'Wǒ xiě wán le. Jiēxiàlái zuò shénme?', '다 썼어요. 다음에 뭐 해요?', '完了 는 ‘끝났다’, 接下来 는 ‘이어서’예요.'),
            ('질문', '这个字怎么读？', 'Zhège zì zěnme dú?', '이 글자 어떻게 읽어요?', '怎么读 는 어떻게 읽는지 묻는 말이에요.'),
            ('친구', '我可以和你一起玩吗？', 'Wǒ kěyǐ hé nǐ yìqǐ wán ma?', '나랑 같이 놀래?', '和 는 ‘~와 함께’예요.'),
            ('알림', '老师，我肚子疼。', 'Lǎoshī, wǒ dùzi téng.', '선생님, 배가 아파요', '疼 은 아프다는 뜻이에요.'),
            ('부탁', '老师，我能去医务室吗？', 'Lǎoshī, wǒ néng qù yīwùshì ma?', '선생님, 보건실에 가도 돼요?', '医务室 은 보건실이에요.'),
            ('확인', '这样写对吗？', 'Zhèyàng xiě duì ma?', '이렇게 쓰면 맞아요?', '这样 는 ‘이렇게’라는 뜻이에요.'),
        ],
        3: [
            ('부탁', '老师，能再解释一遍吗？', 'Lǎoshī, néng zài jiěshì yí biàn ma?', '선생님, 다시 설명해 주시겠어요?', '解释 는 설명하다예요.'),
            ('의견', '我觉得这个答案是对的，因为故事里是这样写的。', 'Wǒ juéde zhège dá’àn shì duì de, yīnwèi gùshi lǐ shì zhèyàng xiě de.', '이야기에 그렇게 나와서 이 답이 맞는 것 같아요', '因为 는 ‘왜냐하면’이에요.'),
            ('부탁', '我可以和同学一起做吗？', 'Wǒ kěyǐ hé tóngxué yìqǐ zuò ma?', '친구랑 같이 해도 돼요?', '同学 는 같은 반 친구예요.'),
            ('질문', '这个词是什么意思？', 'Zhège cí shì shénme yìsi?', '이 단어 무슨 뜻이에요?', '意思 는 뜻이에요.'),
            ('부탁', '我可以把想法说给大家听吗？', 'Wǒ kěyǐ bǎ xiǎngfǎ shuō gěi dàjiā tīng ma?', '제 생각을 다 같이 말해도 돼요?', '想法 는 생각, 大家 는 모두예요.'),
            ('알림', '我还需要一点时间。', 'Wǒ hái xūyào yìdiǎn shíjiān.', '시간이 조금 더 필요해요', '需要 는 필요하다예요.'),
            ('알림', '我的作业忘在家里了。', 'Wǒ de zuòyè wàng zài jiā lǐ le.', '숙제를 집에 두고 왔어요', '忘 은 잊다, 두고 오다예요.'),
            ('부탁', '今天我可以当组长吗？', 'Jīntiān wǒ kěyǐ dāng zǔzhǎng ma?', '오늘 제가 모둠장 해도 돼요?', '组长 은 모둠장이에요.'),
            ('부탁', '我可以大声读吗？', 'Wǒ kěyǐ dàshēng dú ma?', '소리 내어 읽어도 돼요?', '大声 은 큰 소리로예요.'),
            ('질문', '我们还有多少时间？', 'Wǒmen hái yǒu duōshao shíjiān?', '시간 얼마나 남았어요?', '多少 는 얼마나(양)예요.'),
        ],
        4: [
            ('부탁', '能不能举个例子说明一下？', 'Néng bu néng jǔ ge lìzi shuōmíng yíxià?', '예를 하나 들어 설명해 주시겠어요?', '举个例子 는 예를 들다는 뜻이에요.'),
            ('의견', '我同意你的看法，不过我想补充一点。', 'Wǒ tóngyì nǐ de kànfǎ, búguò wǒ xiǎng bǔchōng yìdiǎn.', '네 생각에 동의해요, 다만 하나 덧붙이고 싶어요', '补充 는 보충하다예요.'),
            ('제안', '我们分工合作会更快。', 'Wǒmen fēngōng hézuò huì gèng kuài.', '역할을 나눠 하면 더 빨라요', '分工 은 역할을 나누는 것이에요.'),
            ('사과', '对不起打断一下，我有个问题。', 'Duìbuqǐ dǎduàn yíxià, wǒ yǒu ge wèntí.', '끼어들어 미안한데, 질문이 있어요', '打断 은 말을 끊다예요.'),
            ('발표', '我查了资料，发现有三种方法。', 'Wǒ chá le zīliào, fāxiàn yǒu sān zhǒng fāngfǎ.', '자료를 찾아보니 세 가지 방법이 있었어요', '资料 는 자료, 方法 은 방법이에요.'),
            ('정리', '时间不够，我们下次继续吧。', 'Shíjiān bú gòu, wǒmen xià cì jìxù ba.', '시간이 부족하니 다음에 이어서 해요', '够 는 충분하다, 继续 는 계속하다예요.'),
            ('의견', '我不同意，因为这样做不安全。', 'Wǒ bù tóngyì, yīnwèi zhèyàng zuò bù ānquán.', '반대해요, 이렇게 하면 안전하지 않아요', '安全 은 안전이라는 뜻이에요.'),
            ('발표', '请大家看一下黑板上的例子。', 'Qǐng dàjiā kàn yíxià hēibǎn shàng de lìzi.', '다들 칠판의 예를 봐 주세요', '看一下 은 한번 보다예요.'),
            ('발표', '今天我可以第一个发言吗？', 'Jīntiān wǒ kěyǐ dì yī ge fāyán ma?', '오늘 제가 먼저 발표해도 돼요?', '发言 은 발언하다예요.'),
            ('의견', '我们组的答案不一样，可以说说理由吗？', 'Wǒmen zǔ de dá’àn bù yíyàng, kěyǐ shuōshuo lǐyóu ma?', '우리 모둠 답이 달라요, 이유를 말해도 될까요?', '理由 는 이유, 不一样 은 다르다예요.'),
        ],
    },
    'fr': {
        1: [
            ('인사', 'Bonjour ! Je m’appelle Candy.', '봉주르! 즈 마펠 캔디', '안녕! 내 이름은 캔디야', 'Je m’appelle 는 ‘내 이름은 ~야’예요.'),
            ('고마움', 'Merci beaucoup !', '메르시 보쿠', '정말 고마워', '천만에요는 De rien 이에요.'),
            ('사과', 'Pardon, madame.', '파르동, 마담', '선생님, 죄송해요', '남자 선생님은 monsieur (므시외)예요.'),
            ('부탁', 'Je voudrais de l’eau, s’il te plaît.', '즈 부드레 드 로, 실르 플레', '물 좀 주세요', 'Je voudrais 는 ‘~을 원해요’의 공손한 말이에요.'),
            ('알림', 'Je ne comprends pas.', '즈 느 콩프랑 파', '못 알아들었어요', 'comprends 는 이해하다예요.'),
            ('인사', 'Au revoir !', '오 르부아르', '안녕히 계세요', '헤어질 때 쓰는 인사예요.'),
            ('질문', 'Comment tu t’appelles ?', '코망 튀 타펠', '이름이 뭐야?', '친구에게는 tu, 어른께는 vous 를 써요.'),
            ('친구', 'On joue ensemble ?', '옹 주 앙상블', '같이 놀래?', 'On 은 ‘우리’라는 뜻으로 자주 써요.'),
        ],
        2: [
            ('질문', 'Où est la salle de classe ?', '우 에 라 살 드 클라스', '교실이 어디예요?', 'Où est ~? 는 ‘~이 어디예요?’예요.'),
            ('부탁', 'Je peux aller aux toilettes ?', '즈 푸 알레 오 트왈레트', '화장실에 가도 돼요?', 'Je peux ~ ? 는 허락을 구하는 말이에요.'),
            ('부탁', 'Tu peux m’aider, s’il te plaît ?', '튀 푸 메데, 실르 플레', '도와줄 수 있어?', 'm’aider 는 ‘나를 돕다’예요.'),
            ('알림', 'J’ai oublié mes devoirs.', '제 우블리에 메 드부아르', '숙제를 잊어버렸어요', 'les devoirs 는 숙제예요.'),
            ('질문', 'C’est quelle page ?', '세 켈 파주', '몇 쪽이에요?', 'quelle 은 ‘어떤’이라는 뜻이에요.'),
            ('확인', 'J’ai fini !', '제 피니', '다 했어요!', 'finir 는 끝내다예요.'),
            ('부탁', 'Est-ce que je peux aller à l’infirmerie ?', '에스 크 즈 푸 알레 아 랭피르므리', '보건실에 가도 돼요?', 'l’infirmerie 는 보건실이에요.'),
            ('확인', 'C’est juste, comme ça ?', '세 쥐스트, 콤 사', '이렇게 하면 맞아요?', 'juste 는 ‘맞는’이라는 뜻이에요.'),
        ],
        3: [
            ('부탁', 'Pouvez-vous répéter, s’il vous plaît ?', '푸베 부 레페테, 실부 플레', '다시 말씀해 주시겠어요?', '선생님께는 vous 로 말해요.'),
            ('의견', 'Je pense que c’est correct, parce que l’histoire le dit.', '즈 팡스 크 세 코레크트, 파르스크 리스투아르 르 디', '이야기에 그렇게 나와서 이게 맞는 것 같아요', 'parce que 는 ‘왜냐하면’이에요.'),
            ('질문', 'Qu’est-ce que ça veut dire ?', '케스 크 사 뵈 디르', '이게 무슨 뜻이에요?', 'Ça veut dire 는 ‘~라는 뜻이에요’예요.'),
            ('부탁', 'Je peux travailler avec un ami ?', '즈 푸 트라바예 아베크 앵 나미', '친구랑 같이 해도 돼요?', 'travailler 는 공부하다·일하다예요.'),
            ('알림', 'J’ai besoin de plus de temps.', '제 브주앵 드 플뤼 드 통', '시간이 더 필요해요', 'avoir besoin de 는 ‘~이 필요하다’예요.'),
            ('부탁', 'Est-ce que je peux être chef de groupe ?', '에스 크 즈 푸 에트르 셰프 드 그루프', '제가 모둠장 해도 될까요?', 'le chef de groupe 은 모둠장이에요.'),
            ('부탁', 'Je peux lire à voix haute ?', '즈 푸 리르 아 부아 오트', '소리 내어 읽어도 돼요?', 'à voix haute 는 ‘소리 내어’예요.'),
            ('질문', 'Il reste combien de temps ?', '일 레스트 콩비앙 드 통', '시간 얼마나 남았어요?', 'Il reste 는 ‘~이 남았다’예요.'),
        ],
        4: [
            ('부탁', 'Pouvez-vous donner un exemple ?', '푸베 부 도네 앵 넥상플', '예를 하나 들어 주시겠어요?', 'donner un exemple 는 예를 들다예요.'),
            ('의견', 'Je suis d’accord, mais j’ajouterais un point.', '즈 쉬 다코르, 메 자주트레 앵 프왕', '동의해요, 다만 하나 덧붙이고 싶어요', 'être d’accord 는 동의하다예요.'),
            ('제안', 'On peut se partager le travail.', '옹 푸 스 파르타주 르 트라바이', '역할을 나눠서 해요', 'partager 는 나누다예요.'),
            ('사과', 'Excusez-moi de vous interrompre.', '엑스퀴제 무아 드 부 장테롱프르', '끼어들어 죄송해요', 'interrompre 는 말을 끊다예요.'),
            ('발표', 'D’après mes recherches, il y a trois solutions.', '다프레 메 르셰르슈, 일 리 아 트루아 솔뤼시옹', '제가 찾아보니 세 가지 해결책이 있어요', 'd’après 는 ‘~에 따르면’이에요.'),
            ('정리', 'Le temps est fini, on continue la prochaine fois.', '르 통 에 피니, 옹 콩티뉘 라 프로셴 푸아', '시간이 다 됐어요, 다음에 이어서 해요', 'la prochaine fois 는 다음 번이에요.'),
            ('발표', 'Est-ce que je peux commencer aujourd’hui ?', '에스 크 즈 푸 코망세 오주르뒤', '오늘 제가 먼저 시작해도 돼요?', 'commencer 는 시작하다예요.'),
            ('의견', 'Notre réponse est différente, on peut expliquer pourquoi.', '노트르 레퐁스 에 디페랑트, 옹 푸 엑스플리케 푸르쿠아', '우리 답이 달라요, 이유를 설명해도 돼요', 'différent 는 다르다는 뜻이에요.'),
        ],
    },
}

# ------------------------------------------------------------- 코스 할 일
COURSE = {
    'en': {
        1: [
            ('그림책 한 권을 3번 읽기 — 1번은 그림만, 2번은 소리 내어, 3번은 따라 읽기', '10분이면 충분해요. 같은 책을 반복하는 게 좋아요'),
            ('책에서 본 색깔 낱말 3개(red, blue, yellow)를 집 안 물건에 붙이고 말하기', '포스트잇에 낱말을 쓰고 눈에 잘 보이는 곳에 붙여요'),
            ('I like ____. / I can ____. 로 오늘 한 일 3문장 말하기', '말한 문장은 어른이 받아 적어 주면 다음에 다시 읽어요'),
        ],
        2: [
            ('새 책 한 권을 그림만 보고 무슨 이야기인지 한국어로 먼저 말하기', '내 짐작과 다른 부분을 찾아보는 재미가 있어요'),
            ('소리 내어 한 챕터 읽고 모르는 낱말 3개에 포스트잇 붙이기', '낱말은 사진으로 찍어 두면 나중에 복습하기 좋아요'),
            ('오늘 읽은 책에서 마음에 든 문장 하나를 따라 쓰고 소리 내어 읽기', '마침표·쉼표에서 잠깐 쉬어 읽어요'),
        ],
        3: [
            ('새 챕터 1개를 소리 내어 읽고 모르는 단어 3개를 뜻·예문과 함께 공책에 적기', '챕터 하나에 15~20분, 모르는 단어는 넘겨 읽어도 돼요'),
            ('읽은 챕터를 5문장으로 줄여 말하기(처음·가운데·끝)', '한국어로 먼저 말하고 영어로 한 번 더 말해요'),
            ('주인공에게 3문장 편지 쓰기 — Dear ___, I think you should …', '인물의 선택에 내 의견을 붙여요'),
        ],
        4: [
            ('한 챕터를 읽고 인물의 행동이 옳았는지 근거 2가지로 말하기', 'because, so, but 으로 이유를 이어 말해요'),
            ('모르는 낱말 5개를 문맥으로 짐작해 적고 사전 뜻과 비교하기', '공책을 ‘내 짐작’과 ‘사전’ 두 칸으로 나눠 적어요'),
            ('책의 다음 장면을 5문장으로 직접 써 보기', '새로 배운 낱말 2개를 꼭 넣어요'),
        ],
    },
    'ko': {
        1: [
            ('그림책 한 권을 글자를 짚어 가며 소리 내어 읽기', '손가락으로 짚으면 글자와 소리가 잘 이어져요'),
            ('오늘 읽은 책에 나온 낱말 3개로 끝말잇기 놀이 하기', '낱말의 뜻을 아이 말로 설명해 보게 해요'),
            ('책 속 장면 하나를 골라 가족에게 말로 설명하기', '“여기서 토끼가 어떻게 했어?”처럼 물어 주세요'),
        ],
        2: [
            ('짧은 동화 한 편을 소리 내어 읽고 재미있었던 장면을 한 문장으로 말하기', '읽은 뒤 바로 말하면 기억에 오래 남아요'),
            ('모르는 낱말 3개를 표시하고 가족에게 물어 뜻 알아 오기', '낱말 카드로 만들어 벽에 붙여 두면 좋아요'),
            ('책 제목을 보고 내용을 짐작해 말한 뒤 읽고 비교하기', '내 짐작이 맞았는지 확인하는 재미를 붙여 줘요'),
        ],
        3: [
            ('동화 한 편(10~15분 분량)을 읽고 주인공이 한 일 3가지를 순서대로 정리하기', '처음·다음·마지막으로 나눠 말해요'),
            ('마음에 든 문장 하나를 옮겨 쓰고 왜 좋았는지 한 줄로 쓰기', '문장을 고르는 것만으로도 어휘가 늘어요'),
            ('책에 나온 어려운 낱말 3개를 골라 쉬운 말로 바꿔 보기', '예: ‘덧붙이다’ → ‘더 보태다’'),
        ],
        4: [
            ('장편 한 챕터를 읽고 사건·원인·결과를 표로 정리하기', '표 칸을 직접 그려 보게 해요'),
            ('인물의 마음이 바뀐 까닭을 근거를 들어 말하기', '“왜 그렇게 생각해?”라고 한 번 더 물어요'),
            ('읽은 내용을 200자로 줄여 쓰고 친구에게 소개하는 말 3문장 만들기', '소개하는 말에는 재미있는 장면을 꼭 넣어요'),
        ],
    },
    'zh': {
        1: [
            ('병음 보면서 성조 살려 오늘의 문장 5개 따라 읽기', '1·2·3·4성은 손으로 높낮이를 그려 가며 읽어요'),
            ('책 한 페이지에서 아는 한자 5개 찾아 소리 내어 읽기', '찾은 한자는 공책에 크게 써 봐요'),
            ('老师好 · 谢谢 같은 인사말을 가족에게 하루 세 번 말하기', '상황을 만들어 역할극처럼 해 보세요'),
        ],
        2: [
            ('그림책 한 권을 병음 도움을 받아 소리 내어 읽기(하루 5페이지)', '모르는 글자는 병음만 보고 넘어가도 돼요'),
            ('모르는 한자 3개를 공책에 쓰고 병음과 뜻 적기', '한자를 쓸 때 획순을 함께 익혀요'),
            ('오늘의 학교 문장 8개 중 3개를 골라 상황 역할극 하기', '선생님 역할과 학생 역할을 바꿔 가며 해요'),
        ],
        3: [
            ('짧은 이야기 한 편을 병음 없이 읽고 모르는 글자만 병음 확인하기', '먼저 끝까지 읽고 나서 병음을 봐요'),
            ('읽은 내용을 중국어 3문장으로 말해 보기', '然后(~한 다음), 因为(왜냐하면)을 꼭 넣어요'),
            ('새 낱말 5개로 짧은 문장 만들기', '만든 문장은 소리 내어 두 번 읽어요'),
        ],
        4: [
            ('200자 정도의 글을 읽고 중심 내용을 중국어로 3문장 요약하기', '처음·가운데·끝으로 나눠 요약해요'),
            ('모르는 낱말 5개를 문맥으로 짐작해 뜻을 적고 사전과 비교하기', '짐작과 사전 뜻을 두 칸에 나눠 적어요'),
            ('학교에서 쓸 문장 2개를 골라 선생님께 묻는 상황을 만들어 말하기', '높임 표현(您)도 함께 익혀요'),
        ],
    },
    'fr': {
        1: [
            ('알파벳 이름과 소리 26개를 10개씩 나눠 소리 내어 따라 하기', '하루 10분, 노래로 익히면 더 오래 기억해요'),
            ('Bonjour · Merci · Au revoir 인사말을 상황에 맞춰 하루 세 번 말하기', '아침·고마울 때·헤어질 때로 나눠 써요'),
            ('색깔 낱말 4개(rouge, bleu, jaune, vert)로 방 안 물건 말하기', '물건을 가리키며 C’est rouge. 라고 말해요'),
        ],
        2: [
            ('아주 짧은 그림책 한 권을 소리 내어 읽기(한 페이지에 한 문장)', '모르는 낱말은 뜻보다 소리부터 익혀요'),
            ('오늘의 학교 문장 8개 중 4개를 골라 따라 읽고 뜻 확인하기', '발음 칸의 한글 발음을 먼저 읽고 프랑스어로 읽어요'),
            ('Je m’appelle … / J’ai … ans. 로 자기소개 3문장 말하기', '이름과 나이를 넣어 실제로 말해 보게 해요'),
        ],
        3: [
            ('짧은 이야기 한 편을 읽고 아는 낱말에 동그라미 치기', '동그라미가 늘어나는 걸 눈으로 확인해요'),
            ('모르는 낱말 3개를 골라 뜻을 찾고 소리 내어 3번 읽기', '낱말을 문장에 넣어 말해 보면 더 좋아요'),
            ('오늘의 문장으로 선생님께 묻는 상황극 하기', '질문과 대답을 번갈아 해 보세요'),
        ],
        4: [
            ('100단어 정도의 글을 읽고 한국어로 3문장 요약하기', '누가·무엇을·왜 로 나눠 요약해요'),
            ('parce que · mais · donc 를 넣어 내 의견 3문장 말하기', '접속사마다 손가락을 하나씩 접어 가며 말해요'),
            ('새 낱말 5개로 짧은 문장을 만들어 공책에 쓰기', '쓴 문장은 소리 내어 읽고 뜻을 말해요'),
        ],
    },
}


def speaking_rows():
    rows = []
    for code, _label in LANGS:
        for tier in (1, 2, 3, 4):
            for i, item in enumerate(SPEAKING[code][tier], start=1):
                situation, text, reading, ko, tip = item
                rows.append({
                    'lang': code,
                    'tier': tier,
                    'no': i,
                    'situation': situation,
                    'text': text,
                    'reading': reading,
                    'ko': ko,
                    'tip': tip,
                })
    return rows


def course_rows():
    rows = []
    for code, _label in LANGS:
        for tier in (1, 2, 3, 4):
            for i, item in enumerate(COURSE[code][tier], start=1):
                task, hint = item
                rows.append({'lang': code, 'tier': tier, 'no': i, 'task': task, 'hint': hint})
    return rows


def update_library():
    path = os.path.join(ROOT, 'public', 'data', 'library.json')
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    data['speaking'] = speaking_rows()
    data['courseTasks'] = course_rows()
    meta = data.setdefault('meta', {})
    meta['version'] = 7
    meta['speakingCount'] = len(data['speaking'])
    meta['courseTaskCount'] = len(data['courseTasks'])
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    return len(data['speaking']), len(data['courseTasks'])


def md_table(headers, rows):
    out = ['| ' + ' | '.join(headers) + ' |', '| ' + ' | '.join(['---'] * len(headers)) + ' |']
    for r in rows:
        out.append('| ' + ' | '.join(str(c).replace('|', '/') for c in r) + ' |')
    return '\n'.join(out)


def speaking_markdown(code, label):
    step_names = {1: 'Step 1', 2: 'Step 2', 3: 'Step 3', 4: 'Step 4'}
    rows = []
    for tier in (1, 2, 3, 4):
        for i, item in enumerate(SPEAKING[code][tier], start=1):
            situation, text, reading, ko, tip = item
            rows.append([label, step_names[tier], situation, text, reading, ko, tip])
    return md_table(['언어', '단계', '상황', '문장', '발음', '한국어 뜻', '팁'], rows)


def course_markdown():
    step_names = {1: 'Step 1', 2: 'Step 2', 3: 'Step 3', 4: 'Step 4'}
    label_of = dict(LANGS)
    rows = []
    for code, _ in LANGS:
        for tier in (1, 2, 3, 4):
            for task, hint in COURSE[code][tier]:
                rows.append([label_of[code], step_names[tier], task, hint])
    return md_table(['언어', '단계', '할 일', '힌트'], rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--print', action='store_true', help='Markdown 만 보여 주기')
    args = parser.parse_args()

    sections = []
    for code, label in LANGS:
        sections.append((f'speaking-{code}.md', speaking_markdown(code, label)))
    sections.append(('course-tasks.md', course_markdown()))

    if args.print:
        for name, md in sections:
            print('===== ' + name)
            print(md)
            print()
        return

    os.makedirs(OUT_DIR, exist_ok=True)
    for name, md in sections:
        with open(os.path.join(OUT_DIR, name), 'w', encoding='utf-8') as f:
            f.write(md + '\n')

    n_speak, n_course = update_library()
    print(f'library.json: speaking {n_speak}개 · courseTasks {n_course}개')
    print('notion-tables/: ' + ', '.join(name for name, _ in sections))


if __name__ == '__main__':
    main()

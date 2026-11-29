
alter table baseball_online.rooms
 add column advanced boolean not null default false,
 add column max_innings integer not null default 3 check(max_innings in (3,6,9)),
 add column manual_field boolean not null default false,
 add column manual_run boolean not null default false,
 add column home_team jsonb, add column away_team jsonb,
 add column home_order integer not null default 0, add column away_order integer not null default 0,
 add column field_kind text, add column field_at timestamptz, add column field_target integer,
 add column field_grade text, add column run_base integer;
create table baseball_online.catalog (id text primary key,name text not null,team text not null,role text not null check(role in ('bat','pitch')),contact integer not null,power integer not null,rating integer not null);
create table baseball_online.progress (uid uuid primary key,xp integer not null default 0 check(xp>=0),levels jsonb not null default '{}'::jsonb);
create table baseball_online.results (
 code text primary key, host uuid not null,guest uuid not null,host_name text not null,guest_name text not null,
 home_score int not null,away_score int not null,winner uuid,innings int not null,forfeit boolean not null,
 season text not null,finished_at timestamptz not null default now()
);
create index baseball_results_host_idx on baseball_online.results(host,finished_at desc);
create index baseball_results_guest_idx on baseball_online.results(guest,finished_at desc);
create index baseball_results_season_idx on baseball_online.results(season);
alter table baseball_online.catalog enable row level security;
alter table baseball_online.progress enable row level security;
alter table baseball_online.results enable row level security;
revoke all on baseball_online.catalog,baseball_online.progress,baseball_online.results from public,anon,authenticated;
insert into baseball_online.catalog(id,name,team,role,contact,power,rating) values
('brothers|王威晨','王威晨','brothers','bat',70,52,55),
('brothers|王政順','王政順','brothers','bat',53,37,55),
('brothers|江坤宇','江坤宇','brothers','bat',67,50,55),
('brothers|江忠城','江忠城','brothers','pitch',55,55,71),
('brothers|宋晟睿','宋晟睿','brothers','bat',58,57,55),
('brothers|李聖裕','李聖裕','brothers','bat',58,52,55),
('brothers|岳東華','岳東華','brothers','bat',63,53,55),
('brothers|岳政華','岳政華','brothers','bat',47,48,55),
('brothers|林吳晉瑋','林吳晉瑋','brothers','bat',56,46,55),
('brothers|林志綱','林志綱','brothers','bat',57,55,55),
('brothers|林瑞鈞','林瑞鈞','brothers','bat',60,59,55),
('brothers|徐紹予','徐紹予','brothers','bat',59,56,55),
('brothers|徐博瑋','徐博瑋','brothers','bat',59,55,55),
('brothers|高宇杰','高宇杰','brothers','bat',68,49,55),
('brothers|張士綸','張士綸','brothers','bat',80,57,55),
('brothers|張仁瑋','張仁瑋','brothers','bat',72,55,55),
('brothers|張志豪','張志豪','brothers','bat',43,41,55),
('brothers|許庭綸','許庭綸','brothers','bat',37,42,55),
('brothers|陳九登','陳九登','brothers','bat',61,55,55),
('brothers|陳俊秀','陳俊秀','brothers','bat',57,50,55),
('brothers|陳統恩','陳統恩','brothers','bat',49,46,55),
('brothers|陳琥','陳琥','brothers','pitch',55,55,73),
('brothers|曾頌恩','曾頌恩','brothers','bat',67,63,55),
('brothers|黃韋盛','黃韋盛','brothers','bat',65,52,55),
('brothers|黃鈞麟','黃鈞麟','brothers','bat',60,55,55),
('brothers|楊祥禾','楊祥禾','brothers','bat',59,55,55),
('brothers|詹子賢','詹子賢','brothers','bat',59,48,55),
('brothers|劉貴元','劉貴元','brothers','bat',57,54,55),
('hawks|王柏融','王柏融','hawks','bat',57,52,55),
('hawks|王博玄','王博玄','hawks','bat',74,52,55),
('hawks|朱盟','朱盟','hawks','bat',50,48,55),
('hawks|吳念庭','吳念庭','hawks','bat',59,44,55),
('hawks|吳明鴻','吳明鴻','hawks','bat',54,51,55),
('hawks|吳柏萱','吳柏萱','hawks','bat',55,50,55),
('hawks|宋柏翰','宋柏翰','hawks','bat',49,48,55),
('hawks|杜家明','杜家明','hawks','bat',48,47,55),
('hawks|林家鋐','林家鋐','hawks','bat',50,41,55),
('hawks|紀慶然','紀慶然','hawks','bat',56,41,55),
('hawks|胡冠俞','胡冠俞','hawks','bat',53,49,55),
('hawks|高聖恩','高聖恩','hawks','bat',64,54,55),
('hawks|郭阜林','郭阜林','hawks','bat',56,44,55),
('hawks|陳文杰','陳文杰','hawks','bat',64,55,55),
('hawks|陳世嘉','陳世嘉','hawks','bat',35,35,55),
('hawks|陳致嘉','陳致嘉','hawks','bat',48,46,55),
('hawks|陳飛霖','陳飛霖','hawks','bat',55,53,55),
('hawks|曾子祐','曾子祐','hawks','bat',65,50,55),
('hawks|曾昱磬','曾昱磬','hawks','bat',35,35,55),
('hawks|湯家豪','湯家豪','hawks','bat',63,49,55),
('hawks|黃劼希','黃劼希','hawks','bat',45,47,55),
('hawks|黃秉揚','黃秉揚','hawks','bat',51,49,55),
('hawks|董秉軒','董秉軒','hawks','bat',57,54,55),
('hawks|劉時豪','劉時豪','hawks','bat',51,42,55),
('hawks|藍寅倫','藍寅倫','hawks','bat',71,54,55),
('hawks|顏采丞','顏采丞','hawks','bat',51,50,55),
('hawks|顏郁軒','顏郁軒','hawks','bat',40,43,55),
('hawks|顏清浤','顏清浤','hawks','bat',56,50,55),
('hawks|魔鷹','魔鷹','hawks','bat',70,76,55),
('dragons|王順和','王順和','dragons','bat',60,53,55),
('dragons|冉皓燐','冉皓燐','dragons','bat',56,49,55),
('dragons|石翔宇','石翔宇','dragons','bat',53,52,55),
('dragons|吉力吉撈．鞏冠','吉力吉撈．鞏冠','dragons','bat',44,41,55),
('dragons|朱育賢','朱育賢','dragons','bat',50,51,55),
('dragons|吳承皓','吳承皓','dragons','bat',59,55,55),
('dragons|李展毅','李展毅','dragons','bat',51,48,55),
('dragons|李凱威','李凱威','dragons','bat',60,47,55),
('dragons|林孝程','林孝程','dragons','bat',56,51,55),
('dragons|林辰勳','林辰勳','dragons','bat',62,44,55),
('dragons|姚冠瑋','姚冠瑋','dragons','bat',56,54,55),
('dragons|拿莫．伊漾','拿莫．伊漾','dragons','bat',54,59,55),
('dragons|張政禹','張政禹','dragons','bat',68,49,55),
('dragons|張祐嘉','張祐嘉','dragons','bat',52,41,55),
('dragons|張祐銘','張祐銘','dragons','bat',65,67,55),
('dragons|許博閎','許博閎','dragons','bat',54,51,55),
('dragons|郭天信','郭天信','dragons','bat',57,52,55),
('dragons|陳子豪','陳子豪','dragons','bat',39,40,55),
('dragons|陳思仲','陳思仲','dragons','bat',48,45,55),
('dragons|曾聖安','曾聖安','dragons','bat',35,35,55),
('dragons|陽念祖','陽念祖','dragons','bat',59,55,55),
('dragons|黃柏豪','黃柏豪','dragons','bat',59,54,55),
('dragons|劉俊緯','劉俊緯','dragons','bat',63,50,55),
('dragons|劉基鴻','劉基鴻','dragons','bat',55,51,55),
('dragons|蔣少宏','蔣少宏','dragons','bat',47,41,55),
('lions|王翾祐','王翾祐','lions','bat',67,59,55),
('lions|田子杰','田子杰','lions','bat',45,47,55),
('lions|全紹凱','全紹凱','lions','bat',57,53,55),
('lions|朱迦恩','朱迦恩','lions','bat',67,59,55),
('lions|何恆佑','何恆佑','lions','bat',50,48,55),
('lions|余羿賢','余羿賢','lions','bat',59,55,55),
('lions|吳柏賢','吳柏賢','lions','bat',57,55,55),
('lions|李丞齡','李丞齡','lions','bat',51,51,55),
('lions|林子豪','林子豪','lions','bat',62,52,55),
('lions|林佳緯','林佳緯','lions','bat',37,35,55),
('lions|林泓弦','林泓弦','lions','bat',50,40,55),
('lions|林祖傑','林祖傑','lions','bat',53,46,55),
('lions|林培緯','林培緯','lions','bat',68,50,55),
('lions|林靖凱','林靖凱','lions','bat',41,41,55),
('lions|邱智呈','邱智呈','lions','bat',59,49,55),
('lions|柯育民','柯育民','lions','bat',45,43,55),
('lions|張偉聖','張偉聖','lions','bat',64,59,55),
('lions|張皓崴','張皓崴','lions','bat',67,50,55),
('lions|張翔','張翔','lions','bat',51,46,55),
('lions|許哲晏','許哲晏','lions','bat',35,35,55),
('lions|陳重羽','陳重羽','lions','bat',74,52,55),
('lions|陳重廷','陳重廷','lions','bat',47,43,55),
('lions|陳傑憲','陳傑憲','lions','bat',79,60,55),
('lions|陳聖平','陳聖平','lions','bat',51,49,55),
('lions|陳鏞基','陳鏞基','lions','bat',64,45,55),
('lions|潘傑楷','潘傑楷','lions','bat',74,58,55),
('lions|潘磊','潘磊','lions','bat',46,47,55),
('lions|戴伯丞','戴伯丞','lions','bat',52,49,55),
('lions|蘇智傑','蘇智傑','lions','bat',58,59,55),
('guardians|孔念恩','孔念恩','guardians','bat',68,54,55),
('guardians|王正棠','王正棠','guardians','bat',57,49,55),
('guardians|王念好','王念好','guardians','bat',44,49,55),
('guardians|王苡丞','王苡丞','guardians','bat',53,49,55),
('guardians|王勝偉','王勝偉','guardians','bat',54,52,55),
('guardians|申皓瑋','申皓瑋','guardians','bat',60,50,55),
('guardians|池恩齊','池恩齊','guardians','bat',48,37,55),
('guardians|李宗賢','李宗賢','guardians','bat',53,45,55),
('guardians|辛元旭','辛元旭','guardians','bat',52,50,55),
('guardians|周佳樂','周佳樂','guardians','bat',54,50,55),
('guardians|林岱安','林岱安','guardians','bat',35,39,55),
('guardians|林岳谷','林岳谷','guardians','bat',62,49,55),
('guardians|林書逸','林書逸','guardians','bat',52,43,55),
('guardians|林澤彬','林澤彬','guardians','bat',75,53,55),
('guardians|范國宸','范國宸','guardians','bat',67,62,55),
('guardians|高捷','高捷','guardians','bat',50,47,55),
('guardians|張育成','張育成','guardians','bat',67,68,55),
('guardians|張育豪','張育豪','guardians','bat',39,37,55),
('guardians|張洺瑀','張洺瑀','guardians','bat',52,45,55),
('guardians|陳真','陳真','guardians','bat',56,51,55),
('guardians|童堉誠','童堉誠','guardians','bat',56,42,55),
('guardians|楊泯貽','楊泯貽','guardians','bat',55,52,55),
('guardians|葉子霆','葉子霆','guardians','bat',44,35,55),
('guardians|董子恩','董子恩','guardians','bat',65,50,55),
('guardians|豊暐','豊暐','guardians','bat',53,51,55),
('guardians|劉俊豪','劉俊豪','guardians','bat',45,35,55),
('guardians|蔡袁華辰','蔡袁華辰','guardians','bat',59,55,55),
('guardians|盧柏華','盧柏華','guardians','bat',55,53,55),
('guardians|戴培峰','戴培峰','guardians','bat',47,39,55),
('monkeys|成晉','成晉','monkeys','bat',47,35,55),
('monkeys|何品室融','何品室融','monkeys','bat',35,35,55),
('monkeys|余德龍','余德龍','monkeys','bat',53,54,55),
('monkeys|宋嘉翔','宋嘉翔','monkeys','bat',38,35,55),
('monkeys|李勛傑','李勛傑','monkeys','bat',46,49,55),
('monkeys|杜禹鋒','杜禹鋒','monkeys','bat',56,54,55),
('monkeys|林子偉','林子偉','monkeys','bat',55,47,55),
('monkeys|林立','林立','monkeys','bat',69,52,55),
('monkeys|林承飛','林承飛','monkeys','bat',35,35,55),
('monkeys|林泓育','林泓育','monkeys','bat',59,52,55),
('monkeys|林政華','林政華','monkeys','bat',57,46,55),
('monkeys|林禹叡','林禹叡','monkeys','bat',57,55,55),
('monkeys|林智平','林智平','monkeys','bat',60,44,55),
('monkeys|邱邦','邱邦','monkeys','bat',59,55,55),
('monkeys|邱勝宥','邱勝宥','monkeys','bat',59,55,55),
('monkeys|威克','威克','monkeys','bat',51,63,55),
('monkeys|馬傑森','馬傑森','monkeys','bat',64,50,55),
('monkeys|張閔勛','張閔勛','monkeys','bat',51,47,55),
('monkeys|張趙紘','張趙紘','monkeys','bat',43,43,55),
('monkeys|梁家榮','梁家榮','monkeys','bat',61,49,55),
('monkeys|許賀捷','許賀捷','monkeys','bat',50,45,55),
('monkeys|陳佳樂','陳佳樂','monkeys','bat',46,44,55),
('monkeys|陳晨威','陳晨威','monkeys','bat',74,60,55),
('monkeys|曾冠傑','曾冠傑','monkeys','bat',55,52,55),
('monkeys|游承勳','游承勳','monkeys','bat',53,52,55),
('monkeys|董順傑','董順傑','monkeys','bat',53,52,55),
('monkeys|道威聖','道威聖','monkeys','bat',54,49,55),
('monkeys|劉子杰','劉子杰','monkeys','bat',56,43,55),
('monkeys|歐晉','歐晉','monkeys','bat',53,51,55),
('monkeys|鍾玉成','鍾玉成','monkeys','bat',55,53,55),
('monkeys|嚴宏鈞','嚴宏鈞','monkeys','bat',37,35,55),
('brothers|羅戈','羅戈','brothers','pitch',55,55,80),
('brothers|伍立辰','伍立辰','brothers','pitch',55,55,69),
('brothers|呂彥青','呂彥青','brothers','pitch',55,55,73),
('brothers|王凱程','王凱程','brothers','pitch',55,55,70),
('monkeys|威能帝','威能帝','monkeys','pitch',55,55,85),
('monkeys|林子崴','林子崴','monkeys','pitch',55,55,74),
('monkeys|賴胤豪','賴胤豪','monkeys','pitch',55,55,69),
('monkeys|莊昕諺','莊昕諺','monkeys','pitch',55,55,74),
('monkeys|陳柏豪','陳柏豪','monkeys','pitch',55,55,71),
('monkeys|陳冠宇','陳冠宇','monkeys','pitch',55,55,77),
('guardians|游霆崴','游霆崴','guardians','pitch',55,55,71),
('guardians|石梓霖','石梓霖','guardians','pitch',55,55,72),
('guardians|張瑞麟','張瑞麟','guardians','pitch',55,55,71),
('guardians|李建勳','李建勳','guardians','pitch',55,55,72),
('lions|郭俊麟','郭俊麟','lions','pitch',55,55,70),
('lions|姚杰宏','姚杰宏','lions','pitch',55,55,72),
('lions|李其峰','李其峰','lions','pitch',55,55,72),
('lions|辛俊昇','辛俊昇','lions','pitch',55,55,69),
('lions|劉予承','劉予承','lions','pitch',55,55,72),
('lions|鍾允華','鍾允華','lions','pitch',55,55,74),
('monkeys|麥斯威尼','麥斯威尼','monkeys','pitch',55,55,70),
('monkeys|蘇俊璋','蘇俊璋','monkeys','pitch',55,55,73),
('monkeys|王志煊','王志煊','monkeys','pitch',55,55,71),
('dragons|魔神龍','魔神龍','dragons','pitch',55,55,78),
('dragons|李超','李超','dragons','pitch',55,55,74),
('dragons|林子昱','林子昱','dragons','pitch',55,55,71),
('dragons|林鋅杰','林鋅杰','dragons','pitch',55,55,73),
('dragons|陳冠偉','陳冠偉','dragons','pitch',55,55,77),
('hawks|艾速特','艾速特','hawks','pitch',55,55,82),
('hawks|王躍霖','王躍霖','hawks','pitch',55,55,73),
('hawks|黃群','黃群','hawks','pitch',55,55,73),
('guardians|魔力藍','魔力藍','guardians','pitch',55,55,78),
('guardians|張奕','張奕','guardians','pitch',55,55,76),
('guardians|曾峻岳','曾峻岳','guardians','pitch',55,55,77),
('lions|喬登','喬登','lions','pitch',55,55,79),
('lions|鄭副豪','鄭副豪','lions','pitch',55,55,71),
('lions|黃竣彥','黃竣彥','lions','pitch',55,55,72),
('lions|髙塩將樹','髙塩將樹','lions','pitch',55,55,73),
('lions|邱浩鈞','邱浩鈞','lions','pitch',55,55,72),
('brothers|陳冠穎','陳冠穎','brothers','pitch',55,55,74),
('brothers|余謙','余謙','brothers','pitch',55,55,67),
('monkeys|曾家輝','曾家輝','monkeys','pitch',55,55,76),
('guardians|李東洺','李東洺','guardians','pitch',55,55,73),
('guardians|林栚呈','林栚呈','guardians','pitch',55,55,73),
('guardians|廖任磊','廖任磊','guardians','pitch',55,55,71),
('hawks|江承諺','江承諺','hawks','pitch',55,55,75),
('hawks|陳柏清','陳柏清','hawks','pitch',55,55,75),
('hawks|施子謙','施子謙','hawks','pitch',55,55,71),
('hawks|韋宏亮','韋宏亮','hawks','pitch',55,55,68),
('dragons|伍鐸','伍鐸','dragons','pitch',55,55,68),
('dragons|呂偉晟','呂偉晟','dragons','pitch',55,55,73),
('dragons|王伯洋','王伯洋','dragons','pitch',55,55,74),
('hawks|王維中','王維中','hawks','pitch',55,55,69),
('hawks|陳宇宏','陳宇宏','hawks','pitch',55,55,73),
('hawks|許育銘','許育銘','hawks','pitch',55,55,72),
('hawks|林詩翔','林詩翔','hawks','pitch',55,55,75),
('dragons|梅賽鍶','梅賽鍶','dragons','pitch',55,55,72),
('dragons|李致霖','李致霖','dragons','pitch',55,55,70),
('dragons|黃暐傑','黃暐傑','dragons','pitch',55,55,71),
('hawks|黃子鵬','黃子鵬','hawks','pitch',55,55,71),
('dragons|郭郁政','郭郁政','dragons','pitch',55,55,71),
('dragons|林凱威','林凱威','dragons','pitch',55,55,71),
('lions|獅帝芬','獅帝芬','lions','pitch',55,55,76),
('lions|高偉強','高偉強','lions','pitch',55,55,72),
('brothers|黎克','黎克','brothers','pitch',55,55,69),
('monkeys|艾菩樂','艾菩樂','monkeys','pitch',55,55,72),
('monkeys|朱承洋','朱承洋','monkeys','pitch',55,55,73),
('guardians|威戈神','威戈神','guardians','pitch',55,55,69),
('guardians|劉昱言','劉昱言','guardians','pitch',55,55,72),
('lions|胡智爲','胡智爲','lions','pitch',55,55,69),
('hawks|後勁','後勁','hawks','pitch',55,55,74),
('monkeys|魔爾曼','魔爾曼','monkeys','pitch',55,55,75),
('dragons|鋼龍','鋼龍','dragons','pitch',55,55,79),
('brothers|鄭浩均','鄭浩均','brothers','pitch',55,55,71),
('brothers|李振昌','李振昌','brothers','pitch',55,55,72),
('guardians|江國豪','江國豪','guardians','pitch',55,55,69),
('guardians|李吳永勤','李吳永勤','guardians','pitch',55,55,72),
('lions|布雷克','布雷克','lions','pitch',55,55,75),
('guardians|阿部雄大','阿部雄大','guardians','pitch',55,55,74),
('hawks|坎南','坎南','hawks','pitch',55,55,74),
('dragons|蔣銲','蔣銲','dragons','pitch',55,55,79),
('guardians|賴鴻誠','賴鴻誠','guardians','pitch',55,55,71),
('hawks|賴智垣','賴智垣','hawks','pitch',55,55,72),
('hawks|黃紹睿','黃紹睿','hawks','pitch',55,55,71),
('monkeys|盧冠宇','盧冠宇','monkeys','pitch',55,55,70),
('monkeys|王奕翔','王奕翔','monkeys','pitch',55,55,72),
('dragons|吳君奕','吳君奕','dragons','pitch',55,55,72),
('lions|吳承諭','吳承諭','lions','pitch',55,55,72),
('brothers|勝騎士','勝騎士','brothers','pitch',55,55,79),
('brothers|魏碩成','魏碩成','brothers','pitch',55,55,69),
('monkeys|邱駿威','邱駿威','monkeys','pitch',55,55,73),
('guardians|陳品宏','陳品宏','guardians','pitch',55,55,70),
('brothers|錢可倫','錢可倫','brothers','pitch',55,55,71),
('brothers|蔡齊哲','蔡齊哲','brothers','pitch',55,55,72),
('lions|李軍','李軍','lions','pitch',55,55,73),
('hawks|李欣穎','李欣穎','hawks','pitch',55,55,74),
('lions|張宥謙','張宥謙','lions','pitch',55,55,69),
('guardians|鈴木駿輔','鈴木駿輔','guardians','pitch',55,55,76),
('brothers|謝榮豪','謝榮豪','brothers','pitch',55,55,73),
('lions|銳力獅','銳力獅','lions','pitch',55,55,78),
('monkeys|劉家翔','劉家翔','monkeys','pitch',55,55,73),
('hawks|許峻暘','許峻暘','hawks','pitch',55,55,73),
('lions|林子崴','林子崴','lions','pitch',55,55,72),
('guardians|王偉軒','王偉軒','guardians','pitch',55,55,72),
('dragons|曾仁和','曾仁和','dragons','pitch',55,55,74),
('brothers|德保拉','德保拉','brothers','pitch',55,55,73),
('lions|江少慶','江少慶','lions','pitch',55,55,73),
('lions|林詔恩','林詔恩','lions','pitch',55,55,73),
('dragons|趙璟榮','趙璟榮','dragons','pitch',55,55,73),
('guardians|陳仕朋','陳仕朋','guardians','pitch',55,55,70),
('brothers|林暉盛','林暉盛','brothers','pitch',55,55,71);
create function baseball_online.team_snapshot(u uuid,a jsonb) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare ids text[]; pid text; lv jsonb; hitters jsonb; pitcher jsonb;
begin
 select levels into lv from baseball_online.progress where uid=u;
 lv:=coalesce(lv,'{}'::jsonb);
 if a is null or a='null'::jsonb then
  select array_agg(id order by score desc,id) into ids from (select id,contact+power score from baseball_online.catalog where role='bat' order by contact+power desc,id limit 9) t;
  select id into pid from baseball_online.catalog where role='pitch' order by rating desc,id limit 1;
 else
  if jsonb_typeof(a->'hitters') is distinct from 'array' then raise exception '請選擇九位打者';end if;
  if jsonb_array_length(a->'hitters')<>9 then raise exception '請選擇九位打者';end if;
  select array_agg(value order by ordinality) into ids from jsonb_array_elements_text(a->'hitters') with ordinality;
  pid:=a->>'pitcher';
 end if;
 if (select count(distinct c.id) from baseball_online.catalog c where c.id=any(ids) and role='bat')<>9 then raise exception '打者重複或不在名單';end if;
 select jsonb_agg(to_jsonb(c)||jsonb_build_object('level',coalesce((lv->>c.id)::int,1)) order by a.n) into hitters
 from unnest(ids) with ordinality a(id,n) join baseball_online.catalog c on c.id=a.id;
 select to_jsonb(c)||jsonb_build_object('level',coalesce((lv->>c.id)::int,1)) into pitcher from baseball_online.catalog c where c.id=pid and role='pitch';
 if pitcher is null then raise exception '投手不在名單';end if;
 return jsonb_build_object('hitters',hitters,'pitcher',pitcher);
end; $f$;
revoke all on function baseball_online.team_snapshot(uuid,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION baseball_online.api(op text, args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); r baseball_online.rooms%rowtype; sv baseball_online.saves%rowtype;
 c text:=upper(trim(coalesce(args->>'code',''))); nick text; pitch text; zone int; guess int; swing text;
 batter uuid; pitcher uuid; outcome text; hit int:=0; run_count int:=0; p float8; prob float8;
 resolved boolean:=false; pa_done boolean:=false; force_base integer:=1; added_outs integer:=1; training baseball_online.progress%rowtype; selected jsonb; bat_card jsonb; pitch_card jsonb; field_err float8; season_key text:=to_char(timezone('Asia/Taipei',now()),'YYYY-MM'); reward boolean:=false;
 timing_error float8; timing_grade text; prev_rev int; old_bases int; i int; dest int; advance_out boolean:=false; finish_game boolean:=false; answer jsonb;
begin
 if u is null then raise exception '需要登入'; end if;
 if op='catalog' then
  select * into training from baseball_online.progress where uid=u;
  return jsonb_build_object('xp',coalesce(training.xp,0),'levels',coalesce(training.levels,'{}'::jsonb),'players',(select jsonb_agg(to_jsonb(x) order by x.role,x.team,x.name) from baseball_online.catalog x));
 elsif op='train' then
  if not exists(select 1 from baseball_online.catalog where id=args->>'id') then raise exception '球員不存在';end if;
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '房間進行中不能升級';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-progress',0));
  insert into baseball_online.progress(uid) values(u) on conflict do nothing;
  select * into training from baseball_online.progress where uid=u for update;
  i:=coalesce((training.levels->>(args->>'id'))::int,1);
  if i>=5 or training.xp<i*30 then raise exception '已滿級或線上 XP 不足';end if;
  update baseball_online.progress set xp=xp-i*30,levels=jsonb_set(levels,array[args->>'id'],to_jsonb(i+1),true) where uid=u returning * into training;
  return jsonb_build_object('xp',training.xp,'levels',training.levels);
 elsif op='season_rank' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into answer from (
   select nickname,games,wins,losses,ties,points,case when points>=120 then '傳奇' when points>=60 then '鑽石' when points>=30 then '黃金' when points>=12 then '白銀' else '青銅' end as tier
   from (select uid,(array_agg(nickname order by finished_at desc))[1] nickname,count(*) games,count(*) filter(where winner=uid) wins,count(*) filter(where winner is not null and winner<>uid) losses,count(*) filter(where winner is null) ties,sum(case when winner=uid then 3 when winner is null then 1 else 0 end) points
    from (select host uid,host_name nickname,winner,finished_at from baseball_online.results where season=season_key union all select guest,guest_name,winner,finished_at from baseball_online.results where season=season_key) a group by uid) b
   order by points desc,wins desc,games desc,nickname limit 50) t;
  return jsonb_build_object('season',season_key,'rows',answer);
 elsif op='history' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into answer from (
   select code,case when host=u then guest_name else host_name end opponent,case when host=u then home_score else away_score end my_score,case when host=u then away_score else home_score end rival_score,
    case when winner is null then '和' when winner=u then '勝' else '敗' end outcome,innings,forfeit,season,finished_at
   from baseball_online.results where host=u or guest=u order by finished_at desc limit 50) t;
  return answer;
 elsif op='rank' then
  select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into answer from
   (select nickname,games,wins,losses,ties from baseball_online.ranking where games>0 order by wins desc, wins::numeric/games desc, games desc limit 50) x;
  return answer;
 elsif op='save_get' then
  select * into sv from baseball_online.saves where uid=u;
  if not found then return jsonb_build_object('revision',0); end if;
  return jsonb_build_object('revision',sv.revision,'payload',sv.payload,'updated_at',sv.updated_at);
 elsif op='save_put' then
  if jsonb_typeof(args->'payload') is distinct from 'object' or octet_length((args->'payload')::text)>262144 then raise exception '備份格式或大小不符'; end if;
  prev_rev:=(args->>'revision')::int;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-save',0));
  select * into sv from baseball_online.saves where uid=u for update;
  if coalesce(sv.revision,0) is distinct from prev_rev then raise exception '備份版本已變更，請重新讀取'; end if;
  insert into baseball_online.saves(uid,payload,revision) values(u,args->'payload',prev_rev+1)
  on conflict(uid) do update set payload=excluded.payload,revision=excluded.revision,updated_at=now();
  return jsonb_build_object('revision',prev_rev+1);
 elsif op='resume' then
  select * into r from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours' order by updated_at desc limit 1;
  if not found then return null; end if;
 elsif op='create' then
  nick:=left(trim(coalesce(args->>'name','')),20);
  if nick='' then raise exception '請輸入暱稱'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-room',0));
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '已有進行中的房間，請繼續或離開'; end if;
  if (select count(*) from baseball_online.rooms where host=u and created_at>now()-interval '1 hour')>=12 then raise exception '建立房間過於頻繁'; end if;
  i:=coalesce((args->>'innings')::int,3);if i not in (3,6,9) then raise exception '局數須為3、6或9';end if;
  selected:=case when args->>'advanced'='true' then baseball_online.team_snapshot(u,args->'team') else null end;
  insert into baseball_online.rooms(host,host_name,mode,advanced,max_innings,manual_field,manual_run,home_team)
  values(u,nick,case when args->>'mode'='3d' then '3d' else 'strategy' end,coalesce(args->>'advanced'='true',false),i,coalesce(args->>'field'='manual' and args->>'advanced'='true',false),coalesce(args->>'run'='manual' and args->>'advanced'='true',false),selected) returning * into r;
 elsif op='join' then
  nick:=left(trim(coalesce(args->>'name','')),20);
  if nick='' then raise exception '請輸入暱稱'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-room',0));
  select * into r from baseball_online.rooms where code=c and updated_at>now()-interval '24 hours' for update;
  if not found or r.host=u or r.status<>'waiting' or r.guest is not null then raise exception '房間不存在、已滿或不能加入自己'; end if;
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '已有進行中的房間'; end if;
  if r.advanced and coalesce(args->>'advanced','false')<>'true' then raise exception '請更新至 v5.5 後加入';end if;
  selected:=case when r.advanced then baseball_online.team_snapshot(u,args->'team') else null end;
  update baseball_online.rooms set guest=u,guest_name=nick,away_team=selected,status='playing',rev=rev+1,last_result='開賽！客隊進攻',updated_at=now() where code=c returning * into r;
 else
  select * into r from baseball_online.rooms where code=c and (host=u or guest=u) and updated_at>now()-interval '24 hours' for update;
  if not found then raise exception '房間不存在或無權存取'; end if;
  if op='get' then null;
  elsif op='forfeit' then
   if r.rev is distinct from (args->>'rev')::int or r.status not in ('waiting','playing') then raise exception '房間狀態已變更'; end if;
   -- Waiting rooms can be cancelled; active games count as a forfeit.
   if r.status='waiting' then r.status:='cancelled';
   else r.status:='finished';r.winner:=case when r.host=u then r.guest else r.host end;finish_game:=true; end if;
   r.last_result:='玩家離開比賽';
  else
   if r.status<>'playing' or r.rev is distinct from (args->>'rev')::int then raise exception '房間狀態已變更'; end if;
   batter:=case when r.half=0 then r.guest else r.host end;
   pitcher:=case when r.half=0 then r.host else r.guest end;
   if r.advanced then
     bat_card:=case when r.half=0 then r.away_team->'hitters'->r.away_order else r.home_team->'hitters'->r.home_order end;
     pitch_card:=case when r.half=0 then r.home_team->'pitcher' else r.away_team->'pitcher' end;
   end if;
   if op='field_ready' then
     if not r.advanced or r.phase<>'field' or u<>pitcher or r.field_at is not null then raise exception '尚未輪到你接球';end if;
     r.field_at:=clock_timestamp()+interval '2.2 seconds';r.last_result:='準備接球';
   elsif op='catch' then
     if not r.advanced or r.phase<>'field' or u<>pitcher or r.field_at is null or clock_timestamp()<r.field_at then raise exception '尚未到接球時間';end if;
     field_err:=abs(extract(epoch from (clock_timestamp()-r.field_at))*1000-1090);
     r.field_grade:=case when field_err<=230 then 'PERFECT' when field_err<=480 then 'GOOD' else 'MISS' end;
     if r.field_grade='MISS' then hit:=1;outcome:='接球失誤';resolved:=true;
     elsif r.field_kind='fly' then advance_out:=true;outcome:='飛球接殺！';resolved:=true;
     else r.phase:='throw';r.field_at:=null;r.last_result:='接球成功・選擇傳球壘包';end if;
   elsif op='throw_ready' then
     if r.phase<>'throw' or u<>pitcher or r.field_at is not null then raise exception '尚未輪到你傳球';end if;
     i:=(args->>'base')::int;
     if i is null or i not between 1 and 4 or (i>=2 and (r.bases&((1<<(i-1))-1))<>((1<<(i-1))-1)) then raise exception '只能傳向可封殺的壘包';end if;
     r.field_target:=i;r.field_at:=clock_timestamp()+interval '2.2 seconds';r.last_result:='準備傳球';
   elsif op='field_throw' then
     if r.phase<>'throw' or u<>pitcher or r.field_at is null or clock_timestamp()<r.field_at then raise exception '尚未到傳球時間';end if;
     field_err:=abs(extract(epoch from (clock_timestamp()-r.field_at))*1000-1090);
     if field_err>480 then hit:=1;outcome:='傳球失誤';
     else
       force_base:=r.field_target;advance_out:=true;outcome:='封殺出局！';
       if force_base=2 and r.outs<2 and r.field_grade='PERFECT' and field_err<=230 then added_outs:=2;outcome:='雙殺！';end if;
     end if;resolved:=true;
   elsif op='field_auto' then
     if not r.advanced or r.phase not in ('field','throw') or u<>pitcher then raise exception '尚未輪到你守備';end if;
     if random()<.86 then advance_out:=true;outcome:='自動守備出局';else hit:=1;outcome:='自動守備失誤';end if;resolved:=true;
   elsif op='run' then
     if not r.advanced or r.phase<>'run' or u<>batter or r.run_base not in (2,3) then raise exception '尚未輪到你跑壘';end if;
     if args->>'choice'='hold' then outcome:='保守停壘';
     elsif args->>'choice'='advance' then
       i:=r.run_base;r.bases:=r.bases& ~(1<<(i-1));
       prob:=case when i=3 then .72 else .82 end;
       if random()<prob then
         if i=3 then run_count:=1;else r.bases:=r.bases|4;end if;outcome:='積極進壘成功！';
       else r.outs:=r.outs+1;outcome:='跑壘出局';end if;
     else raise exception '跑壘指令不正確';end if;
     resolved:=true;
   elsif op='pitch' then
    pitch:=args->>'pitch';zone:=(args->>'zone')::int;
    if u<>pitcher or r.phase<>'pitch' then raise exception '尚未輪到你投球'; end if;
    if pitch is null or pitch not in ('FF','SL','CH','CU') or zone is null or zone not between 0 and 9 then raise exception '球種或位置不正確'; end if;
    r.secret_pitch:=pitch;r.secret_zone:=zone;r.phase:='swing';r.pitch_at:=null;r.flight_ms:=case pitch when 'FF' then 1500 when 'SL' then 1660 when 'CH' then 1900 else 1810 end;r.last_timing:=null;r.last_result:='投手已出手，等待打者';
   elsif op='arm' then
    if r.mode<>'3d' or u<>batter or r.phase<>'swing' or r.pitch_at is not null then raise exception '尚未輪到你準備打擊'; end if;
    r.pitch_at:=clock_timestamp()+interval '2.6 seconds';r.last_result:='即將投球';
   elsif op='swing' then
    if u<>batter or r.phase<>'swing' then raise exception '尚未輪到你打擊'; end if;
    swing:=args->>'swing';guess:=(args->>'zone')::int;pitch:=args->>'pitch';
    if swing is null or swing not in ('contact','power','take') or guess is null or guess not between 1 and 9 or pitch is null or pitch not in ('FF','SL','CH','CU') then raise exception '打擊指令不正確'; end if;
    if r.mode='3d' then
      if r.pitch_at is null or clock_timestamp()<r.pitch_at then raise exception '球尚未出手'; end if;
      timing_error:=abs(extract(epoch from (clock_timestamp()-r.pitch_at))*1000-r.flight_ms*.90-90);
      if swing='take' then
        if clock_timestamp()<r.pitch_at+make_interval(secs=>r.flight_ms*.001*.90) then raise exception '來球尚未抵達'; end if;
        timing_grade:='選球';
      elsif timing_error<=170 then timing_grade:='PERFECT';
      elsif timing_error<=340 then timing_grade:='GOOD';
      else timing_grade:='MISS';end if;
      r.last_timing:=timing_grade;
    end if;
    r.last_pitch:=r.secret_pitch;r.last_zone:=r.secret_zone;
    resolved:=true;
    p:=random();
    if swing='take' then
      if r.secret_zone=0 then r.balls:=r.balls+1;outcome:='壞球';
      else r.strikes:=r.strikes+1;outcome:='好球'; end if;
    elsif r.secret_zone=0 or (r.mode='3d' and timing_grade='MISS') then
      r.strikes:=r.strikes+1;outcome:='揮空';
    else
      prob:=case when swing='power' then .20 else .34 end;
      if r.mode='3d' then
        prob:=prob+case when timing_grade='PERFECT' then .32 else .11 end;
      elsif pitch=r.secret_pitch then prob:=prob+.23; end if;
      if r.advanced then
        prob:=greatest(.08,least(.78,prob+(coalesce((bat_card->>'contact')::int,58)-58)*.0025+(coalesce((bat_card->>'level')::int,1)-1)*.012-(coalesce((pitch_card->>'rating')::int,72)-72)*.002-(coalesce((pitch_card->>'level')::int,1)-1)*.010));
      end if;
      if guess=r.secret_zone then prob:=prob+.24;
      elsif abs((guess-1)/3-(r.secret_zone-1)/3)+abs((guess-1)%3-(r.secret_zone-1)%3)=1 then prob:=prob+.10; end if;
      if p<prob then
        p:=random();hit:=case when p<greatest(.03,least(.36,(case when swing='power' then .28 else .08 end)+case when r.advanced then (coalesce((bat_card->>'power')::int,55)-55)*.002+(coalesce((bat_card->>'level')::int,1)-1)*.006 else 0 end)) then 4 when p<.38 then 2 when p<.41 then 3 else 1 end;
        outcome:=case hit when 4 then '全壘打！' when 3 then '三壘安打' when 2 then '二壘安打' else '一壘安打' end;
      elsif p<prob+.18 then r.strikes:=r.strikes+1;outcome:='揮空';
      elsif p<prob+.28 then r.strikes:=least(2,r.strikes+1);outcome:='界外球';
      else
        if r.advanced and r.manual_field then
          r.phase:='field';r.field_kind:=case when random()<.67 then 'ground' else 'fly' end;r.field_at:=null;r.field_grade:=null;r.field_target:=null;
          r.last_result:=case when r.field_kind='ground' then '滾地球・守備機會' else '飛球・守備機會' end;
          resolved:=false;
        else advance_out:=true;outcome:='打者出局';end if;
      end if;
    end if;
    r.secret_pitch:=null;r.secret_zone:=null;r.pitch_at:=null;
   else raise exception '不支援的操作';end if;
   if resolved then
    if r.strikes>=3 then advance_out:=true;outcome:='三振出局'; end if;
    if advance_out then
      r.outs:=least(3,r.outs+added_outs);r.balls:=0;r.strikes:=0;pa_done:=true;
      if added_outs=2 then r.bases:=r.bases& ~1;
      elsif force_base=2 then r.bases:=r.bases|1;
      elsif force_base=3 then r.bases:=r.bases|3;
      elsif force_base=4 then r.bases:=7;end if;
    elsif r.balls>=4 then
      outcome:='四壞保送';pa_done:=true;
      if (r.bases&1)=0 then r.bases:=r.bases|1;
      elsif (r.bases&2)=0 then r.bases:=r.bases|2;
      elsif (r.bases&4)=0 then r.bases:=r.bases|4;
      else run_count:=1;end if;
      r.balls:=0;r.strikes:=0;
    elsif hit>0 then
      pa_done:=true;old_bases:=r.bases;r.bases:=0;
      for i in 1..3 loop
        if (old_bases&(1<<(i-1)))<>0 then dest:=i+hit;
          if dest>=4 then run_count:=run_count+1;else r.bases:=r.bases|(1<<(dest-1));end if;
        end if;
      end loop;
      if hit=4 then run_count:=run_count+1;else r.bases:=r.bases|(1<<(hit-1));end if;
      r.balls:=0;r.strikes:=0;
    end if;
    if pa_done then
      if r.half=0 then r.away_order:=(r.away_order+1)%9;else r.home_order:=(r.home_order+1)%9;end if;
    end if;
    if r.half=0 then r.away_score:=r.away_score+run_count;else r.home_score:=r.home_score+run_count;end if;
    r.last_result:=outcome||case when run_count>0 then '・'||run_count||' 分' else '' end;
    if r.inning=r.max_innings and r.half=1 and r.home_score>r.away_score then finish_game:=true;
    elsif r.outs>=3 then
      if r.inning=r.max_innings and (r.half=1 or r.home_score>r.away_score) then finish_game:=true;
      else r.half:=1-r.half;if r.half=0 then r.inning:=r.inning+1;end if;r.outs:=0;r.bases:=0;r.balls:=0;r.strikes:=0;end if;
    end if;
    r.phase:='pitch';r.secret_pitch:=null;r.secret_zone:=null;r.pitch_at:=null;r.field_at:=null;r.field_target:=null;r.field_kind:=null;r.run_base:=null;
    if not finish_game and r.advanced and r.manual_run and hit in (1,2) and (r.bases&6)<>0 then
      r.run_base:=case when (r.bases&4)<>0 then 3 else 2 end;r.phase:='run';r.last_result:=r.last_result||'・是否積極進壘？';
    end if;
    if finish_game then r.status:='finished';r.winner:=case when r.home_score>r.away_score then r.host when r.away_score>r.home_score then r.guest else null end; end if;
   end if;
  end if;
  if op<>'get' then
    r.rev:=r.rev+1;r.updated_at:=now();
    update baseball_online.rooms set status=r.status,rev=r.rev,inning=r.inning,half=r.half,outs=r.outs,balls=r.balls,strikes=r.strikes,bases=r.bases,home_score=r.home_score,away_score=r.away_score,phase=r.phase,secret_pitch=r.secret_pitch,secret_zone=r.secret_zone,last_result=r.last_result,last_pitch=r.last_pitch,last_zone=r.last_zone,winner=r.winner,updated_at=r.updated_at,pitch_at=r.pitch_at,flight_ms=r.flight_ms,last_timing=r.last_timing,home_order=r.home_order,away_order=r.away_order,field_kind=r.field_kind,field_at=r.field_at,field_target=r.field_target,field_grade=r.field_grade,run_base=r.run_base where code=r.code;
    if finish_game then
      insert into baseball_online.results(code,host,guest,host_name,guest_name,home_score,away_score,winner,innings,forfeit,season)
       values(r.code,r.host,r.guest,r.host_name,r.guest_name,r.home_score,r.away_score,r.winner,r.max_innings,op='forfeit',season_key)
       on conflict(code) do nothing;
      if r.advanced and op<>'forfeit' then
       reward:=not exists(select 1 from baseball_online.results x where x.code<>r.code and not x.forfeit and ((x.host=r.host and x.guest=r.guest) or (x.host=r.guest and x.guest=r.host)) and timezone('Asia/Taipei',x.finished_at)::date=timezone('Asia/Taipei',now())::date);
       if reward then insert into baseball_online.progress(uid,xp) values(r.host,30),(r.guest,30) on conflict(uid) do update set xp=baseball_online.progress.xp+30;end if;
      end if;
      insert into baseball_online.ranking(uid,nickname,games,wins,losses,ties)
      values(r.host,r.host_name,1,case when r.winner=r.host then 1 else 0 end,case when r.winner=r.guest then 1 else 0 end,case when r.winner is null then 1 else 0 end),
            (r.guest,r.guest_name,1,case when r.winner=r.guest then 1 else 0 end,case when r.winner=r.host then 1 else 0 end,case when r.winner is null then 1 else 0 end)
      on conflict(uid) do update set nickname=excluded.nickname,games=baseball_online.ranking.games+1,wins=baseball_online.ranking.wins+excluded.wins,losses=baseball_online.ranking.losses+excluded.losses,ties=baseball_online.ranking.ties+excluded.ties;
    end if;
  end if;
 end if;
 return (to_jsonb(r)-'host'-'guest'-'winner'-'secret_pitch'-'secret_zone')||jsonb_build_object('me',case when r.host=u then 'home' else 'away' end,'winner_side',case when r.winner=r.host then 'home' when r.winner=r.guest then 'away' else null end,'server_now',clock_timestamp(),'live_pitch',case when r.mode='3d' and r.status='playing' and r.pitch_at is not null then r.secret_pitch else null end,'live_zone',case when r.mode='3d' and r.status='playing' and r.pitch_at is not null then r.secret_zone else null end);
end; $function$
;

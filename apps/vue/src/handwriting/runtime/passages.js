(() => {
  'use strict';
  const blocks = {
    ru:[
      [
        'В субботу мы с Машей пошли к реке через старый город. Времени было достаточно, и мы решили записывать по дороге всё, что обычно ускользает от внимания, когда куда-то спешишь.',
        'Утром я нашёл на полке почти пустую тетрадь и взял её с собой на прогулку. Мы договорились встретиться у моста и провести этот день без заранее составленного плана.',
        'После завтрака мы решили пройти пешком от нашего дома до набережной. В рюкзак положили карандаш, тетрадь с мягкой обложкой, пару яблок и складную карту городских улиц.',
      ],[
        'За поворотом открылась маленькая площадь. У дверей булочной дремал рыжий пёс, а над ним ветер осторожно раскачивал вывеску. Мы остановились и попробовали нарисовать её по памяти.',
        'Первой остановкой стал двор с деревянной скамейкой. На спинке кто-то оставил бумажный кораблик. Мы присели рядом и записали несколько слов о том, каким длинным могло быть его путешествие.',
        'На углу мы заметили знакомый дом с совсем незнакомым окном. На подоконнике стоял крошечный сад из глиняных горшков, и возле каждого горшка лежала своя цветная записка.',
      ],[
        'Дальше дорога шла вдоль ряда тополей. Было слышно, как за забором стучит мяч и как на соседней улице звенит велосипед. В тетради для этих звуков нашлось ровно две строки.',
        'Когда мы дошли до воды, облака уже разошлись. Я попробовал описать цвет реки одним словом, потом зачеркнул его и оставил на полях место для маленького рисунка.',
        'На обратном пути мы заговорили о людях, которые каждый день ходят здесь на работу. Интересно, сколько разных историй можно собрать, если попросить каждого рассказать про одно утро.',
      ],[
        'Дома мы развернули карту на кухонном столе и провели на ней линию нашего пути. Теперь на следующей странице тетради хочется отметить совсем другую дорогу и снова отправиться пешком.',
        'Вечером я перелистал записи и увидел, что на каждом листе осталось что-то своё. Несколько слов помогли вспомнить и погоду, и разговор, и даже запах тёплого хлеба.',
        'К ужину тетрадь уже лежала на обычном месте у окна. Мы решили повторить такую прогулку через месяц и сравнить две записи об одних улицах в разное время.',
      ],
    ],
    en:[
      [
        'On Saturday morning we took a notebook and set out for the river. We had the whole day to ourselves and wanted to see what we usually passed without a second glance.',
        'I found a small green notebook on the shelf before breakfast and slipped it into my coat pocket. An hour later we met by the old bridge for a walk around town.',
        'We left the house just after the rain had stopped. There was a pencil in my pocket and a folded map in my bag, but we had no particular destination in mind.',
      ],[
        'Our first stop was a little square behind the bakery. A dog was sleeping in the sun while a wooden sign swung above the door. We tried to sketch it from memory.',
        'We sat down on a wooden bench beside an empty shop. Someone had left a paper boat on the seat, so we wrote a few lines about where it might be going.',
        'Around the corner we found a blue window full of tiny plants. Each pot had its own handwritten label, and one of the labels had a small bird drawn on the back.',
      ],[
        'Further down the street we heard the bell of a bicycle and the sound of a ball bouncing against a wall. We stopped to fit both sounds into a single sentence.',
        'By the time we reached the water the clouds were gone. I tried to name the colour of the river, crossed out the word and left a little space for a drawing.',
        'On the way back we talked about the people who knew these streets by heart. Perhaps each person could tell a completely different story about the very same corner.',
      ],[
        'At home we spread the map on the kitchen table and marked our route in pencil. Next time we will take a different road and see what belongs on the next page.',
        'That evening I opened the notebook again. A handful of words brought back the sound of our footsteps and the smell of fresh bread drifting across the street in the breeze.',
        'Before dinner the notebook was back on the shelf by the window. We decided to repeat the walk in a month and compare our notes when the season had begun to change.',
      ],
    ],
  };
  const used = {};
  function next(language) {
    const key='roscherk.passages.v1.'+language;
    let count=used[language] || 0;
    try {count=Math.max(count,Number((window.frameElement?.plotteryStorage ?? localStorage).getItem(key)) || 0);} catch {}
    const choices=blocks[language], limit=choices.reduce((n,bank)=>n*bank.length,1);
    if (count>=limit) return null;
    used[language]=count+1;
    try {(window.frameElement?.plotteryStorage ?? localStorage).setItem(key,String(count+1));} catch {}
    // 37 is coprime with 81, so every combination occurs once.
    let index=(count*37)%limit;
    return choices.map(bank=>{
      const paragraph=bank[index%bank.length];
      index=Math.floor(index/bank.length);
      return paragraph;
    }).join(' ');
  }
  window.PocherkPassages={next};
})();

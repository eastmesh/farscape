// Splits a pasted Strudel song into the parts that can each play on their own channel, and reduces the song
// to chosen parts. The result is still a plain Strudel program: everything outside the parts is kept as pasted.
// The song is only read as text here, never run.
(function(root){
  'use strict';
  const NAME_LIMIT=40,SNIPPET_LIMIT=80;
  const IDENT=/[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
  const NUMBER=/0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y;
  const PUNCT=/\.\.\.|=>|[=!]==?|\+\+|--|\*\*|&&|\|\||\?\?|\?\.(?!\d)|[<>]=?|[^]/y;
  const words=text=>new Set(text.split(' '));
  // A line break after one of these does not end the statement.
  const OPERAND_FOLLOWS=words('const let var return await typeof new void delete throw in instanceof case else do function class extends import');
  const BLOCKS=words('function class if for while do switch try {');
  const NOT_EXPRESSION=words('function class if for while do switch try { const let var return import export throw break continue debugger');
  // Calls that set the song up and make no sound themselves.
  const SETUP=words('samples setcps setcpm setCps setCpm register all each hush slider initHydra clearHydra initAudio aliasBank soundAlias useRNG createParam createParams loadOrc registerSound console fetch');
  const NOT_PATTERN=words('true false null undefined NaN Infinity function class async await new typeof void delete Math JSON Object Array Number String Date window document');
  const ARITHMETIC=words('+ - * / % ** ! == === != !== < > <= >= && || & | ^ ~');

  // `at` is the opening quote. A quoted string cannot span lines, so an unclosed one ends with its line.
  function stringEnd(source,at){
    const quote=source[at];
    for(let i=at+1;i<source.length;i++){
      if(source[i]==='\\'){if(source[i+1]==='\r'&&source[i+2]==='\n')i++;i++;}
      else if(source[i]===quote)return i+1;
      else if(source[i]==='\n'||source[i]==='\r')return i;
    }
    return source.length;
  }
  function regexEnd(source,at){
    let set=false;
    for(let i=at+1;i<source.length;i++){
      const c=source[i];
      if(c==='\n'||c==='\r')return i;
      if(c==='\\')i++;
      else if(c==='[')set=true;
      else if(c===']')set=false;
      else if(c==='/'&&!set)return i+1;
    }
    return source.length;
  }
  const endsValue=token=>!!token&&(token.type==='number'||token.type==='string'||token.type==='template'||token.type==='regex'||
    (token.type==='ident'?token.property||!OPERAND_FOLLOWS.has(token.text):/^(?:[)\]}]|\+\+|--)$/.test(token.text)));
  // Tokens from `from` on. `depth` counts the brackets around a token. Inside a template's ${ }, stops at its closing brace.
  function scan(source,from,inTemplate){
    const tokens=[],comments=[];
    let i=from,depth=0,newline=false;
    while(i<source.length){
      const c=source[i],prev=tokens[tokens.length-1];
      if(/\s/.test(c)){if(c==='\n'||c==='\r')newline=true;i++;continue;}
      if(c==='/'&&(source[i+1]==='/'||source[i+1]==='*')){
        const start=i,line=source[i+1]==='/';
        if(line)while(i<source.length&&source[i]!=='\n'&&source[i]!=='\r')i++;
        else{const close=source.indexOf('*/',i+2);i=close<0?source.length:close+2;if(/[\r\n]/.test(source.slice(start,i)))newline=true;}
        comments.push({start,end:i,line,text:source.slice(start+2,i).replace(/\*\/$/,'')});
        continue;
      }
      if(inTemplate&&c==='}'&&!depth)return {tokens,comments,end:i};
      let type='punct',end;
      if(c==='"'||c==="'"){type='string';end=stringEnd(source,i);}
      else if(c==='`'){type='template';end=templateEnd(source,i);}
      else if(c==='/'&&!endsValue(prev)){type='regex';end=regexEnd(source,i);}
      else{
        IDENT.lastIndex=NUMBER.lastIndex=PUNCT.lastIndex=i;
        if(IDENT.test(source)){type='ident';end=IDENT.lastIndex;}
        else if(NUMBER.test(source)){type='number';end=NUMBER.lastIndex;}
        else{PUNCT.test(source);end=PUNCT.lastIndex;}
      }
      const text=source.slice(i,end);
      if(type==='punct'&&/^[)\]}]$/.test(text)&&depth)depth--;
      tokens.push({type,text,start:i,end,depth,newline,property:type==='ident'&&!!prev&&(prev.text==='.'||prev.text==='?.')});
      if(type==='punct'&&/^[([{]$/.test(text))depth++;
      newline=false;i=end;
    }
    return {tokens,comments,end:source.length};
  }
  function templateEnd(source,at){
    for(let i=at+1;i<source.length;i++){
      if(source[i]==='\\')i++;
      else if(source[i]==='`')return i+1;
      else if(source[i]==='$'&&source[i+1]==='{')i=scan(source,i+2,true).end;
    }
    return source.length;
  }

  // Splits tokens into statements the way JavaScript does, including where a line break stands in for a semicolon.
  function statements(tokens){
    const list=[];let current=[];
    const finish=()=>{if(current.length)list.push(current);current=[];};
    for(const token of tokens){
      const prev=current[current.length-1];
      if(prev&&!token.depth&&!prev.depth){
        const continues=token.type==='template'||(token.type==='punct'?!/^(?:\{|\+\+|--)$/.test(token.text):/^(?:in|instanceof)$/.test(token.text));
        if(token.newline&&endsValue(prev)&&!continues)finish();
        else if(prev.text==='}'&&BLOCKS.has(current[0].text)&&!/^(?:else|catch|finally|while)$/.test(token.text))finish();
      }
      if(token.text===';'&&!token.depth)finish();
      else current.push(token);
    }
    finish();
    return list;
  }
  // Splits at commas that are directly inside brackets of the given depth, dropping empty pieces.
  function splitCommas(tokens,depth){
    const list=[[]];
    for(const token of tokens)if(token.text===','&&token.depth===depth)list.push([]);else list[list.length-1].push(token);
    return list.filter(piece=>piece.length);
  }

  // A stack(...) that the expression begins with, and that at most has methods chained after it.
  function stackOf(body){
    if(body.length<3||body[0].text!=='stack'||body[1].text!=='(')return null;
    const close=body.findIndex((token,i)=>i>1&&token.text===')'&&token.depth===body[1].depth);
    if(close<0||(close+1<body.length&&body[close+1].text!=='.'))return null;
    return {from:body[1].end,to:body[close].start,layers:splitCommas(body.slice(2,close),body[1].depth+1)};
  }
  function isPattern(value,notPatterns){
    const first=value[0],outer=value.filter(token=>!token.depth).map(token=>token.text);
    if(first.type==='number'||first.type==='regex'||(first.type==='string'&&first.text[0]==="'"))return false;
    if(first.type==='punct'&&first.text!=='(')return false;
    if(first.type==='ident'&&(NOT_PATTERN.has(first.text)||SETUP.has(first.text)))return false;
    if(value.length===1&&notPatterns.has(first.text))return false;
    return !outer.includes('=>')&&(outer.includes('?')||!outer.some(text=>ARITHMETIC.has(text)));
  }

  function commentName(comment){
    const text=comment.text.trim();
    // Skips switched-off code and notes meant for Strudel itself (@title, mini-off).
    if(/^@|^mini-o|[\r\n"`;{}]|[\w$]\(|=>/.test(text))return '';
    const name=text.replace(/^[\s\-=*#/~_+|>]+|[\s\-=*#/~_+|<:,]+$/g,'').replace(/\s+/g,' ');
    return name.length<=NAME_LIMIT?name:'';
  }
  function anonymousName(source,comments,start,body){
    const end=body[body.length-1].end;
    for(const at of start===body[0].start?[start]:[start,body[0].start]){
      const comment=comments.filter(item=>item.end<=at).pop();
      if(!comment)continue;
      const gap=source.slice(comment.end,at),breaks=gap.match(/\r\n|\r|\n/g)||[];
      if(gap.trim()||breaks.length>1)continue;
      // A comment at the end of the line above belongs to what is on that line.
      if(breaks.length&&at===start&&!/(?:^|[\r\n])[^\S\r\n]*$/.test(source.slice(0,comment.start)))continue;
      const name=commentName(comment);
      if(name)return name;
    }
    if(!/[\r\n]/.test(source.slice(start,end))){
      const after=comments.find(item=>item.start>=end);
      if(after&&after.line&&/^[ \t]*[,;]?[ \t]*$/.test(source.slice(end,after.start))){const name=commentName(after);if(name)return name;}
    }
    if(body[0].type==='ident'&&(!body[1]||body[1].text==='.'))return body[0].text;
    for(let i=0;i+2<body.length;i++){
      if(!/^(?:s|sound)$/.test(body[i].text)||body[i+1].text!=='('||!/^(?:string|template)$/.test(body[i+2].type))continue;
      const sound=body[i+2].text.match(/[A-Za-z0-9]*[A-Za-z][\w-]*/);
      if(sound)return sound[0].slice(0,NAME_LIMIT);
    }
    return '';
  }
  function snippet(source,comments,start,end){
    let text='',at=start;
    for(const comment of comments)if(comment.start>=start&&comment.end<=end){text+=source.slice(at,comment.start);at=comment.end;}
    text=(text+source.slice(at,end)).replace(/\s*[\r\n]\s*(?=\.)/g,'').replace(/\s+/g,' ').trim();
    return text.length>SNIPPET_LIMIT?text.slice(0,SNIPPET_LIMIT-1).replace(/[\ud800-\udbff]$/,'')+'…':text;
  }

  function read(source){
    const {tokens,comments}=scan(source,0,false),labels=[],declarations=[],notPatterns=new Set();
    const all=statements(tokens);
    let bare=null;
    all.forEach((statement,index)=>{
      const [first,second,third]=statement;
      if(first.type==='ident'&&second&&second.text===':'){
        if(!third||third.text===':'||BLOCKS.has(third.text)||/^_|_$/.test(first.text))return;
        labels.push({kind:/^\$+$/.test(first.text)?'anon':'label',label:first,start:first.start,body:statement.slice(2)});
      }else if(/^(?:const|let|var)$/.test(first.text)){
        for(const piece of splitCommas(statement.slice(1),0)){
          if(piece[0].type!=='ident'||piece.length<3||piece[1].text!=='=')continue;
          const body=piece.slice(2);
          if(isPattern(body,notPatterns))declarations.push({kind:'const',label:piece[0],start:first.start,body});
          else notPatterns.add(piece[0].text);
        }
      }else if(!NOT_EXPRESSION.has(first.text)&&isPattern(statement,notPatterns)&&!statement.some(token=>!token.depth&&token.text==='='))
        bare={kind:'song',start:first.start,body:statement,last:index===all.length-1};
    });
    const declared=new Set(declarations.map(item=>item.label.text));
    const known=body=>body.length===1&&declared.has(body[0].text);
    // What plays when there is one expression, and its layers if that is a stack.
    const main=labels.length===1?labels[0]:labels.length?null:bare;
    const stack=main&&stackOf(main.body);
    const layers=stack?stack.layers.map(body=>({kind:'layer',start:body[0].start,body})):[];
    const parts=declarations.concat(
      labels.filter(item=>item.kind==='label'||!(stack||known(item.body))),
      !labels.length&&bare&&!stack&&!known(bare.body)?[bare]:[],
      layers.filter(item=>!known(item.body))).sort((a,b)=>a.start-b.start||a.body[0].start-b.body[0].start);
    const names=new Set(),ids=new Set();
    const unique=(taken,base,join)=>{let value=base;for(let n=2;taken.has(value);n++)value=base+join+n;taken.add(value);return value;};
    // Names written in the song come first, so a guessed name is the one that gets a number.
    for(const part of parts)if(part.label&&part.kind!=='anon'){
      part.name=unique(names,part.label.text,' ');part.id=unique(ids,`${part.kind}:${part.label.text}`,'#');
    }
    parts.forEach((part,index)=>{
      if(part.name)return;
      const base=anonymousName(source,comments,part.start,part.body);
      part.name=unique(names,base||`Part ${index+1}`,' ');
      part.id=part.kind==='song'?'song':unique(ids,`${part.kind}:${base||'part'}`,'#');
    });
    return {parts,labels,comments,main,stack,layers};
  }

  function parts(source){
    source=String(source==null?'':source);
    try{
      const song=read(source);
      return song.parts.map(part=>({id:part.id,name:part.name,code:snippet(source,song.comments,part.body[0].start,part.body[part.body.length-1].end)}));
    }catch{return [];}
  }

  function extract(source,ids){
    source=String(source==null?'':source);
    const song=read(source),chosen=new Set(),wanted=[].concat(ids==null?[]:ids);
    if(!wanted.length)throw new Error('Choose at least one part of the song.');
    for(const id of wanted){
      const part=song.parts.find(item=>item.id===id);
      if(!part)throw new Error(id==='song'?'This song no longer plays as a single part.':
        `The part “${String(id).replace(/^\w+:/,'').replace('#',' ')}” is no longer in this song.`);
      chosen.add(part);
    }
    const {labels,main,stack}=song,edits=[],playing=new Set();
    for(const part of chosen)if(part.kind!=='layer'&&part.kind!=='const')playing.add(part);
    const added=[...chosen].filter(part=>part.kind==='const').sort((a,b)=>a.start-b.start||a.body[0].start-b.body[0].start);
    let lines=added.map(part=>part.label.text);
    if(stack&&!playing.has(main)){
      // A declared part that is a layer stays inside the stack, so what is chained after it still applies.
      const inStack=layer=>chosen.has(layer)||(layer.body.length===1&&lines.includes(layer.body[0].text));
      const kept=song.layers.filter(inStack);
      if(kept.length){
        playing.add(main);
        const held=new Set(kept.map(layer=>layer.body.length===1?layer.body[0].text:''));
        lines=lines.filter(name=>!held.has(name));
        if(kept.length<song.layers.length){
          const texts=kept.map(layer=>source.slice(layer.start,layer.body[layer.body.length-1].end));
          edits.push({from:stack.from,to:stack.to,text:texts.join(', ')});
        }
      }
    }
    // Strudel plays only labels starting with a capital S when there are any, and only the last of two equal labels.
    // A $ in front prevents both.
    const solo=item=>!!item.label&&item.label.text.length>1&&item.label.text[0]==='S';
    const heard=labels.filter(item=>playing.has(item)),mixed=lines.length>0||heard.some(item=>!solo(item));
    for(const item of labels){
      const same=heard.filter(other=>other.label.text===item.label.text).length;
      if(!playing.has(item))edits.push({from:item.start,to:item.start,text:'_'});
      else if((solo(item)&&mixed)||(item.kind==='label'&&same>1))edits.push({from:item.start,to:item.start,text:'$'});
    }
    // An expression without a label is only heard when it comes last and nothing has a label.
    if(main&&!main.label&&playing.has(main)&&(lines.length||!main.last))edits.push({from:main.start,to:main.start,text:'$: '});
    let result=source;
    for(const edit of edits.sort((a,b)=>b.from-a.from))result=result.slice(0,edit.from)+edit.text+result.slice(edit.to);
    const eol=source.includes('\r\n')?'\r\n':'\n';
    for(const name of lines)result+=(/[\r\n]$/.test(result)?'':eol)+`$: ${name}`;
    return result;
  }

  const api={parts,extract};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.StrudelSong=api;
})(typeof window==='undefined'?null:window);

(function(root){
  'use strict';
  const allowed=new Set(['P','BR','STRONG','EM','DEL','CODE','PRE','BLOCKQUOTE','UL','OL','LI','H1','H2','H3','H4','H5','H6','HR','TABLE','THEAD','TBODY','TR','TH','TD','A','IMG']);
  function renderMarkdown(text,entry){
    const template=document.createElement('template');const renderer=new marked.Renderer();
    renderer.html=({text})=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    template.innerHTML=marked.parse(String(text||''),{renderer,gfm:true});
    for(const node of [...template.content.querySelectorAll('*')]){
      if(!allowed.has(node.tagName)){node.replaceWith(document.createTextNode(node.textContent));continue;}
      const href=node.getAttribute('href'),src=node.getAttribute('src'),alt=node.getAttribute('alt');
      for(const attr of [...node.attributes])node.removeAttribute(attr.name);
      if(node.tagName==='A'&&href){
        try{const base='https://github.com/'+entry.repository+'/blob/'+entry.commit+'/';const url=new URL(href,base);if(['https:','http:','mailto:'].includes(url.protocol)){node.href=url.href;node.target='_blank';node.rel='noopener noreferrer';}}
        catch{}
      }
      if(node.tagName==='IMG'){
        // Only packaged source figures are rendered; no source HTML or arbitrary image URLs.
        const path=String(src||'').replace(/^\.\//,'');
        if(entry.assetPaths?.includes(path)){node.src='content/assets/'+entry.repository.split('/')[1]+'/'+path;node.alt=alt||'Course figure';node.loading='lazy';}
        else node.replaceWith(document.createTextNode(alt||'Image reference'));
      }
    }
    return template.content;
  }
  root.LSMarkdown=renderMarkdown;
})(window);

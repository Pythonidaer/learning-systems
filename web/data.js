(function(root){
  'use strict';
  function flatten(nodes, parents=[]){return nodes.flatMap(node=>node.type==='section'?flatten(node.children,[...parents,node]):[{node,parents}]);}
  function allLessons(course){const list=flatten(course.sections);if(course.finalQuiz)list.push({node:course.finalQuiz,parents:[]});return list;}
  function scoreQuiz(questions,answers,passScore=80){if(!questions.length)throw Error('This assessment has no questions.');if(answers.length!==questions.length||answers.some((v,i)=>!Number.isInteger(v)||v<0||v>=questions[i].options.length))throw Error('Answer every question before submitting.');const correct=answers.filter((v,i)=>v===questions[i].answer).length,score=Math.round(correct/questions.length*100);return {score,correct,passed:score>=passScore};}
  function route(course,lesson,slide){const p=new URLSearchParams({course,lesson,slide:String(slide+1)});return '#'+p;}
  const api={flatten,allLessons,scoreQuiz,route};root.LSData=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

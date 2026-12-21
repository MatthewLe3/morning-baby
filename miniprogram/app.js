App({
  globalData:{invite:''},
  onLaunch(options){this.capture(options);require('./utils/store').init()},
  onShow(options){this.capture(options)},
  capture(options){
    const code=options&&options.query&&options.query.code
    if(typeof code==='string'){
      const value=code.trim().toUpperCase()
      if(/^[A-F0-9]{16}$/.test(value))this.globalData.invite=value
    }
  }
})

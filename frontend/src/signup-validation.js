export function validateFirstStep({username,password,confirmPassword}) {
  const errors={}
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/.test(username.trim())) errors.username='Use 3–32 letters, numbers, dots, underscores, or hyphens.'
  if (password.length<10 || password.length>128) errors.password='Use a password between 10 and 128 characters.'
  if (password !== confirmPassword) errors.confirmPassword='Passwords do not match.'
  return errors
}

export function validateDetails({fullName,dateOfBirth,address,file}) {
  const errors={}
  if (fullName.trim().length<2 || fullName.trim().length>160) errors.fullName='Enter a name between 2 and 160 characters.'
  const match=dateOfBirth.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) errors.dateOfBirth='Enter a real date in YYYY-MM-DD format.'
  else {
    const [,year,month,day]=match.map(Number)
    const date=new Date(Date.UTC(year,month-1,day))
    const today=new Date()
    const endOfToday=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate())
    if (date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day||date.getTime()>endOfToday) errors.dateOfBirth='Enter a real date in YYYY-MM-DD format.'
  }
  if (address.trim().length<5 || address.trim().length>500) errors.address='Enter an address between 5 and 500 characters.'
  if (!file) errors.file='Choose one supporting TXT document.'
  else if (!file.name.toLowerCase().endsWith('.txt')) errors.file='Only TXT files are supported.'
  else if (file.size>2*1024*1024) errors.file='The file must be no larger than 2 MiB.'
  return errors
}

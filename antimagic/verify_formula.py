def lab(n):
    fu={i:2*i-1 for i in range(1,n+1)}; fv={j:2*j for j in range(1,n+1)}
    fe={(i,j):n*(2+i)-(j-1) for i in range(1,n+1) for j in range(1,n+1)}
    return fu,fv,fe
for n in range(1,201):
    fu,fv,fe=lab(n)
    allv=list(fu.values())+list(fv.values())+list(fe.values())
    bij=sorted(allv)==list(range(1,2*n+n*n+1))
    ew=[fu[i]+fe[i,j]+fv[j] for (i,j) in fe]
    wu=[fu[i]+sum(fe[i,j] for j in range(1,n+1)) for i in range(1,n+1)]
    wv=[fv[j]+sum(fe[i,j] for i in range(1,n+1)) for j in range(1,n+1)]
    eat=len(set(ew))==len(ew); vat=len(set(wu+wv))==2*n
    super_=max(list(fu.values())+list(fv.values()))==2*n
    if not(bij and eat and vat and super_) or n<=5:
        print(n,bij,super_,eat,vat, sorted(set(wu)&set(wv)), wu if n<=5 else '', wv if n<=5 else '')

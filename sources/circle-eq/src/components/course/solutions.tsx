import { Eq, Sup2, Var } from "@/components/course/bits";

function H({ children }: { children: string }) {
  return <h3 className="mt-8 font-serif text-2xl text-ink">{children}</h3>;
}

export function Solutions() {
  return (
    <div className="max-w-3xl text-pretty leading-relaxed">
      <p className="text-muted">
        以下是給教師核對用的完整講解。學生若已獨立做完各站，可以對照自己的歸納，而不是倒回來抄答案。
      </p>

      <H>一、水平線與鉛垂線</H>
      <p className="mt-3">
        設兩點 <Var>A</Var>(<Var>x</Var>
        <sub>1</sub>, <Var>y</Var>
        <sub>1</sub>)、<Var>B</Var>(<Var>x</Var>
        <sub>2</sub>, <Var>y</Var>
        <sub>2</sub>)。記 Δ<Var>x</Var> = <Var>x</Var>
        <sub>2</sub> − <Var>x</Var>
        <sub>1</sub>，Δ<Var>y</Var> = <Var>y</Var>
        <sub>2</sub> − <Var>y</Var>
        <sub>1</sub>。距離是
      </p>
      <Eq>
        <Var>d</Var> = √(Δ<Var>x</Var>
        <Sup2 /> + Δ<Var>y</Var>
        <Sup2 />)
      </Eq>
      <p>
        若兩點的 <Var>y</Var> 相同，則 Δ<Var>y</Var> = 0。連線與 <Var>x</Var> 軸平行，稱為水平線，方程寫成{" "}
        <Var>y</Var> = <Var>k</Var>。<Var>k</Var> 就是那個共同的 <Var>y</Var>。此時 <Var>d</Var> = |Δ
        <Var>x</Var>|，<Var>y</Var> 的差完全不參與。
      </p>
      <p className="mt-3">
        若兩點的 <Var>x</Var> 相同，則 Δ<Var>x</Var> = 0。連線與 <Var>y</Var> 軸平行，稱為鉛垂線，方程寫成{" "}
        <Var>x</Var> = <Var>h</Var>。此時 <Var>d</Var> = |Δ<Var>y</Var>|。
      </p>
      <p className="mt-3">
        例 1。<Var>A</Var>(−1, 4) 與 <Var>B</Var>(5, 4)：Δ<Var>x</Var> = 6，Δ<Var>y</Var> = 0，所以是水平線{" "}
        <Var>y</Var> = 4，距離 6。
      </p>
      <p className="mt-3">
        例 2。<Var>C</Var>(2, −3) 與 <Var>D</Var>(2, 5)：<Var>x</Var> 都是 2，所以是鉛垂線 <Var>x</Var> = 2。距離
        |5 − (−3)| = 8。負號先相減，再取絕對值，不能寫成 5 − 3。
      </p>
      <p className="mt-3">
        這兩個字母接下來會直接變成圓心：水平方向用 <Var>h</Var> 記圓心的 <Var>x</Var>，鉛垂方向用 <Var>k</Var>{" "}
        記圓心的 <Var>y</Var>。
      </p>

      <H>二、圓的標準式</H>
      <p className="mt-3">
        圓是到定點 (<Var>h</Var>, <Var>k</Var>) 的距離等於定長 <Var>r</Var>（<Var>r</Var> 大於 0）的所有點。設圓上任意一點
        (<Var>x</Var>, <Var>y</Var>)，由距離公式
      </p>
      <Eq>
        √[(<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 />] = <Var>r</Var>
      </Eq>
      <p>
        兩邊都不是負數，平方後仍然等價：
      </p>
      <Eq>
        (<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 /> = <Var>r</Var>
        <Sup2 />
      </Eq>
      <p>
        這就是標準式。左邊是「點到圓心的水平差」與「鉛垂差」各自平方再相加；右邊是半徑的平方，不是半徑。
      </p>
      <p className="mt-3">
        例 1。圓心在原點、半徑 5：<Var>h</Var> = 0、<Var>k</Var> = 0、<Var>r</Var>
        <Sup2 /> = 25，所以 <Var>x</Var>
        <Sup2 /> + <Var>y</Var>
        <Sup2 /> = 25。
      </p>
      <p className="mt-3">
        例 2。(<Var>x</Var> + 3)<Sup2 /> + (<Var>y</Var> − 4)<Sup2 /> = 49。先改回「<Var>x</Var> 減圓心」的樣子：
        <Var>x</Var> + 3 = <Var>x</Var> − (−3)，<Var>y</Var> − 4 = <Var>y</Var> − 4，右邊 49 = 7
        <Sup2 />。圓心 (−3, 4)，半徑 7。常見錯誤是看見加號就把圓心的 <Var>x</Var> 記成正 3。
      </p>
      <p className="mt-3">
        例 3。圓心 (−2, 1)、半徑 6：(<Var>x</Var> − (−2))<Sup2 /> + (<Var>y</Var> − 1)<Sup2 /> = 36，也就是 (
        <Var>x</Var> + 2)<Sup2 /> + (<Var>y</Var> − 1)<Sup2 /> = 36。
      </p>

      <H>三、與水平線、鉛垂線相切</H>
      <p className="mt-3">
        把水平線 <Var>y</Var> = <Var>b</Var> 代入標準式：
      </p>
      <Eq>
        (<Var>x</Var> − <Var>h</Var>)<Sup2 /> = <Var>r</Var>
        <Sup2 /> − (<Var>b</Var> − <Var>k</Var>)<Sup2 />
      </Eq>
      <p>
        圓心到這條水平線的距離是 <Var>d</Var> = |<Var>b</Var> − <Var>k</Var>|。比較 <Var>d</Var> 與 <Var>r</Var>：
      </p>
      <ul className="mt-3 list-disc space-y-2 pl-5">
        <li>距離小於半徑：右邊為正，兩個交點，相交。</li>
        <li>距離等於半徑：右邊為 0，恰有一點，相切。切點是 (h, b)。</li>
        <li>距離大於半徑：右邊為負，沒有交點，相離。</li>
      </ul>
      <p className="mt-3">
        鉛垂線 <Var>x</Var> = <Var>a</Var> 一樣，只是距離改成 |<Var>a</Var> − <Var>h</Var>|。
      </p>
      <p className="mt-3">
        切點為什麼那麼乾淨？因為切線垂直於過切點的半徑。水平線的垂線是鉛垂線，所以半徑必須鉛垂，切點與圓心的{" "}
        <Var>x</Var> 相同，切點是 (<Var>h</Var>, <Var>k</Var> ± <Var>r</Var>)。鉛垂線的垂線是水平線，切點與圓心的{" "}
        <Var>y</Var> 相同，切點是 (<Var>h</Var> ± <Var>r</Var>, <Var>k</Var>)。
      </p>
      <p className="mt-3">
        例。圓 (<Var>x</Var> − 1)<Sup2 /> + (<Var>y</Var> + 2)<Sup2 /> = 9。圓心 (1, −2)，半徑 3。兩條水平切線是{" "}
        <Var>y</Var> = −2 + 3 = 1 與 <Var>y</Var> = −2 − 3 = −5，切點分別是 (1, 1)、(1, −5)。鉛垂線 <Var>x</Var> = 4：
        |4 − 1| = 3 = <Var>r</Var>，相切，切點 (4, −2)。
      </p>

      <H>四、一般式與圓心公式</H>
      <p className="mt-3">
        一般式 <Var>x</Var>
        <Sup2 /> + <Var>y</Var>
        <Sup2 /> + <Var>D</Var>
        <Var>x</Var> + <Var>E</Var>
        <Var>y</Var> + <Var>F</Var> = 0。把常數移到右邊，再配方：
      </p>
      <Eq>
        <Var>x</Var>
        <Sup2 /> + <Var>D</Var>
        <Var>x</Var> + <Var>y</Var>
        <Sup2 /> + <Var>E</Var>
        <Var>y</Var> = −<Var>F</Var>
      </Eq>
      <p>
        <Var>x</Var> 的一次項係數一半是 <Var>D</Var>/2，它的平方是 (<Var>D</Var>/2)<Sup2 />；<Var>y</Var> 同樣加上 (
        <Var>E</Var>/2)<Sup2 />。左右兩邊一起加：
      </p>
      <Eq>
        (<Var>x</Var> + <Var>D</Var>/2)<Sup2 /> + (<Var>y</Var> + <Var>E</Var>/2)<Sup2 /> = (<Var>D</Var>
        <Sup2 /> + <Var>E</Var>
        <Sup2 /> − 4<Var>F</Var>) / 4
      </Eq>
      <p>對照標準式 (<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 /> = <Var>r</Var><Sup2 />，得到</p>
      <Eq>
        圓心 = (−<Var>D</Var>/2, −<Var>E</Var>/2)，<Var>r</Var>
        <Sup2 /> = (<Var>D</Var>
        <Sup2 /> + <Var>E</Var>
        <Sup2 /> − 4<Var>F</Var>) / 4
      </Eq>
      <p>
        負號的來源：一般式寫的是「加上 <Var>D</Var>
        <Var>x</Var>」，標準式寫的是「<Var>x</Var> 減圓心」。所以圓心的 <Var>x</Var> 是 −<Var>D</Var>/2，不是{" "}
        <Var>D</Var>/2。
      </p>
      <p className="mt-3">
        半徑平方大於 0 時是圓；等於 0 時只剩圓心一點（點圓）；小於 0 時沒有實數圖形。
      </p>
      <p className="mt-3">
        課件中的配方法例子：<Var>x</Var>
        <Sup2 /> + <Var>y</Var>
        <Sup2 /> − 6<Var>x</Var> + 4<Var>y</Var> − 3 = 0。移項後右邊是 3。<Var>x</Var> 配上 (−6/2)
        <Sup2 /> = 9，<Var>y</Var> 配上 (4/2)<Sup2 /> = 4。所以
      </p>
      <Eq>
        (<Var>x</Var> − 3)<Sup2 /> + (<Var>y</Var> + 2)<Sup2 /> = 3 + 9 + 4 = 16
      </Eq>
      <p>
        圓心 (3, −2)，半徑 4。用公式核對：<Var>D</Var> = −6，<Var>E</Var> = 4，<Var>F</Var> = −3，圓心 (−
        <Var>D</Var>/2, −<Var>E</Var>/2) = (3, −2)，<Var>r</Var>
        <Sup2 /> = (36 + 16 + 12) / 4 = 16。
      </p>

      <H>五、2012年 DSE 第17題(a)</H>
      <p className="mt-3">
        圓 <Var>C</Var> 的圓心是 (6, 10)，<Var>x</Var> 軸是切線。圓心到 <Var>x</Var> 軸的距離是 10，所以半徑是 10。切點是 (6,
        0)，半徑垂直於切線。
      </p>
      <Eq>
        (<Var>x</Var> − 6)<Sup2 /> + (<Var>y</Var> − 10)<Sup2 /> = 100
      </Eq>
    </div>
  );
}

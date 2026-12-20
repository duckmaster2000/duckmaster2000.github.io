This is a continuation from the other prompt for beats 1-4, this is the remainder of the Linear Regression Talk, covering Loss functions through closed form vectorized linear regression:

Beat 5 (Loss definition and surfaces):
1. This should start as a more traditional slide with the title Loss functions
2. The first line (no bullet point) should say: A *Loss Function* (* here indicates bolding, don't include this clarification in the slide) is a mathematically quantifiable measure of how poorly our model performs. We will be minimizing this.
3. First bullet point: Loss functions are generally differentiable and smooth everywhere. 
4. Second: They act as an approximation of the "True" metric we want to minimize.
5. Third: Our choice of loss function will dramatically impact the final setting of our parameters.
6. Now, Transition to a new slide with the toy non-linear data and the MSE-fit line.
7. Add to the right the Squared Error Header, the formula for squared error beneath it, and the bar of the squared error for the line beneath that.
8. Add new points to the dataset, colored purple, one at a time, and add to the loss bar accordingly (also colored purple).
9. Now remove the bar and the points, and rewrite the equation by adding a 1/n multiple in front, then change the name to "Mean Squared Error".
10. Redraw the bar and add back the purple points, changing the MSE bar accordingly (staying roughly the same but shifting slightly). Then color those new points blue.
11. Now shift the MSE bar to the left reasonably far and add a plot to the right of it. The Y axis will be MSE -- which will correspond directly to the height of the MSE bar, it need not be labelled. The X axis will be the slope m.
12. Now over a symetric range around the optimal slope, interpolate the slope and draw in the function as you go creating a loss surface dependant on just w.
13. zoom into this plot, removing everything else and adding a y axis label : "MSE"
14. Rotate this and add a dimension for b.
15. Now, starting from the current 2d loss surface grow along the b axis making a 3d loss surface. Similarly to w this should be done symetrically around the optimal b.
16. Add a header above it: "MSE loss surface"
17. shift the MSE loss surface and its title to the left half and add a similar surface but for the MAE loss
18. Both the surfaces should be rotating in sync, up until this transition where they stop and shift upward to fit text below saying: Convex surfaces, with arrows appearing after a transition pointing to their respective minimums.  
19. remove the text and zoom back into just the MSE surface.

Beat 6 (Closed form optimization):
1. Start with a new slide, titled Optimizing our parameters
2. Write out the equation for y hat : mx + b
3. Morph the m into a w and highlight it
4. Write the equation for MSE next to it as Loss (y, y hat) = 1/n sum (y hat - y)^2.
5. Below these write the partial derivative of Loss = 0
6. Next, go through the steps of the derivation for the optimal W and b. The optimal weights should be w* and the optimal bias should be b*

Beat 7 (multi-dimensioned linear fit):
1. Begin with the original  Galton data fading in taking up nearly the entire slide
2. Add a new axis to the bottom, relabel the two base axes to mother's height and father's height
3. Now spread out the points across this new axis -- you may again facsimilate the data.
4. Now add a plane of best fit to the plot (MSE minimizing)
5. Next shift and shrink this to be able to fit the equation of this plane on the right: y_hat = w_1 x_1 + w_2 x_2 + b
6. Then morph the values of w_1, w_2, and b to their true values and jiggle the plane around a bit in each dimension to see how they effect its shape, returning to their original positions. Finally morph all the values back into their variables
7. shift the equation up and draw beneath it 2 vectors representing [x1, x2] and [w1 w2].
8. Add an equal sign indicating that the original equation is equal to what follows, then rotate the matrices such that they represent w^T x. First, animate the dot product having the matched terms combine to write the original equation, then have it morph into w^T x + b.
9. Now reorient the vectors such that x and w switch positions, changing the equation to x^T w + b
10. Now, replace the original equation with x^Tw + b by moving that expression above and then fading away the original equation. At the same time shift the vectors for x and w down and write now "x = " followed by the vector and "w = " followed by its vector. 
11. Lastly, rotate the vector for x in its definition such that it is now x^T
12. Change the x^Tw + b above into xw + b.

Beat 8 (optimizing a multi-dim linear model):
1. We will begin remaining on the same slide as the end of beat 7, fade out everything on the right side aside for the definition of our model (yhat = xw + b).
2. Now add error bars in the 3d data (vertical errors from the points to the plane described by our model). Begin spinning the 3d plot slowly.
3. Use those bars to construct two larger loss bars, first one for MAE and then another for MSE, as the MSE one is created the MAE bar should shrink to correctly show the scale different between the two. Make sure there is a label underneath each bar (MSE or MAE)
4. Now readjust the vertical scaling of MAE such that they are roughly the same height (and such that the MSE for the MAE optimal model does not go off the screen).
5. Morph the w and b in the model to the MSE optimal values (show W as a small vector). Then interpolate from the MSE-fit we have to the optimal MAE-fit. Once the MAE-fit is reached fade in an orange plane at that setting and iterpolate the original blue plane back to its MSE-fit. When the MAE-fit plane is added, add two new bars to the right, another above the MAE footer (colored orange) and one above MSE (once again colored orange) representing the losses for the MAE-fit plane. Scale the sizes of the bars accordingly so all can be seen at the same time.
6. Now fade out all of this and load a new slide, this slide should go step by step through the derivation of the MSE optimal parameters very similarly to before except now with out model defined as yhat = x1w1 + x2w2 + b.
7. After doing the derivation, morph the definition to yhat = xw +b and then morph the result for the optimal weights and bias as well.    